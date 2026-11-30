import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createHandler as ticketsHandler, refundCancelledTickets } from "../api/_routes/tickets.js";
import { createHandler as webhookHandler } from "../api/_routes/stripe-webhook.js";
import { ROUTE_NAMES } from "../api/[route].js";
import { money, exactMoney, orderCost, priceLine, leftLine, ticketUrl, codeFrom, ticketError, gateResult, payoutLine } from "../src/lib/ticketRules.js";

const env = { VITE_SUPABASE_URL: "https://p.supabase.co", VITE_SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "service", STRIPE_SECRET_KEY: "sk_test_x", SITE_URL: "https://tunr.app", STRIPE_WEBHOOK_SECRET: "whsec_test" };
function res() {
  const r = { code: 0, body: null, headers: {} };
  r.status = (c) => ((r.code = c), r);
  r.json = (b) => ((r.body = b), r);
  r.setHeader = (k, v) => (r.headers[k] = v);
  return r;
}
const reply = (status, body) => ({ ok: status < 300, status, json: async () => body });
const ORDER = { status: "ok", free: false, order_id: "11111111-1111-1111-1111-111111111111", qty: 2, unit_cents: 2500, fee_cents: 174, total_cents: 5348, stripe_account: "acct_host1", ticket_name: "Show car", event_title: "Spring Show", event_id: "e1" };
function apiFetch({ rpc = {}, stripe = {} } = {}) {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push({ url, init });
    if (url.endsWith("/auth/v1/user")) return reply(init.headers.Authorization === "Bearer good" ? 200 : 401, { id: "u1", email: "h@x.com" });
    const m = url.match(/\/rpc\/(\w+)$/);
    if (m) return reply(200, typeof rpc[m[1]] === "function" ? rpc[m[1]](JSON.parse(init.body || "{}"), init) : rpc[m[1]] ?? { status: "ok" });
    const s = Object.entries(stripe).find(([k]) => url.includes(k));
    if (s) return s[1] instanceof Error ? reply(400, { error: { message: s[1].message } }) : reply(200, s[1]);
    return reply(404, {});
  };
  f.calls = calls;
  return f;
}
const post = (body, token = "good") => ({ method: "POST", headers: { host: "tunr.app", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body });
const form = (body) => new URLSearchParams(body);

test("the route is wired up", () => assert.ok(ROUTE_NAMES.includes("tickets")));

test("buy: a checkout at the database's prices, the ticket money to the host, TUNR's fee kept", async () => {
  const f = apiFetch({ rpc: { start_ticket_order: ORDER }, stripe: { "checkout/sessions": { id: "cs_1", url: "https://checkout.stripe.com/c/pay/cs_1" } } });
  const r = res();
  await ticketsHandler({ env, fetchImpl: f, now: () => 1_800_000_000_000 })(post({ action: "buy", type: "22222222-2222-2222-2222-222222222222", qty: 2 }), r);
  assert.equal(r.code, 200);
  assert.equal(r.body.url, "https://checkout.stripe.com/c/pay/cs_1");
  const call = f.calls.find((c) => c.url.includes("checkout/sessions"));
  const b = form(call.init.body);
  assert.equal(b.get("mode"), "payment");
  assert.equal(b.get("line_items[0][price_data][unit_amount]"), "2500", "the ticket line");
  assert.equal(b.get("line_items[1][price_data][unit_amount]"), "174", "TUNR's fee as its own line");
  assert.equal(b.get("line_items[0][quantity]"), "2");
  assert.equal(b.get("payment_intent_data[application_fee_amount]"), "348", "TUNR keeps 2 × $1.74");
  assert.equal(b.get("payment_intent_data[transfer_data][destination]"), "acct_host1", "the rest goes to the host");
  assert.equal(b.get("metadata[kind]"), "ticket");
  assert.equal(b.get("metadata[order_id]"), ORDER.order_id);
  assert.equal(Number(b.get("expires_at")), 1_800_000_000 + 1830, "closes when the seats are let go");
  const start = f.calls.find((c) => c.url.endsWith("/rpc/start_ticket_order"));
  assert.equal(start.init.headers.Authorization, "Bearer good", "the order is started as the buyer, not the server");
});

test("buy: free tickets skip Stripe; refusals carry the database's reason", async () => {
  const free = apiFetch({ rpc: { start_ticket_order: { status: "ok", free: true } } });
  const r = res();
  await ticketsHandler({ env, fetchImpl: free })(post({ action: "buy", type: "22222222-2222-2222-2222-222222222222", qty: 1 }), r);
  assert.deepEqual(r.body, { free: true });
  assert.equal(free.calls.some((c) => c.url.includes("stripe.com")), false);
  const sold = res();
  await ticketsHandler({ env, fetchImpl: apiFetch({ rpc: { start_ticket_order: { status: "sold_out", left: 1 } } }) })(post({ action: "buy", type: "22222222-2222-2222-2222-222222222222", qty: 2 }), sold);
  assert.deepEqual([sold.code, sold.body.error, sold.body.left], [409, "sold_out", 1]);
  const bad = res();
  await ticketsHandler({ env, fetchImpl: apiFetch() })(post({ action: "buy", type: "not-a-uuid", qty: 1 }), bad);
  assert.deepEqual([bad.code, bad.body.error], [400, "bad_request"]);
});

test("payouts: a new host gets a Stripe Express account, saved by the server, then Stripe's sign-up", async () => {
  const f = apiFetch({ rpc: { my_payout_account: { linked: false, account: null } }, stripe: { "/v1/accounts": { id: "acct_new", charges_enabled: false }, account_links: { url: "https://connect.stripe.com/setup/x" } } });
  const r = res();
  await ticketsHandler({ env, fetchImpl: f })(post({ action: "payouts" }), r);
  assert.equal(r.body.url, "https://connect.stripe.com/setup/x");
  assert.equal(form(f.calls.find((c) => c.url.endsWith("/v1/accounts")).init.body).get("type"), "express");
  const saved = f.calls.find((c) => c.url.endsWith("/rpc/set_payout_account"));
  assert.equal(saved.init.headers.Authorization, "Bearer service", "only the server records an account");
  assert.deepEqual(JSON.parse(saved.init.body), { p_user: "u1", p_account: "acct_new", p_charges: false, p_payouts: false, p_details: false });
  assert.match(form(f.calls.find((c) => c.url.includes("account_links")).init.body).get("return_url"), /payouts=back/);
});

test("payout status is read from Stripe, never taken from the phone", async () => {
  const f = apiFetch({ rpc: { my_payout_account: { linked: true, account: "acct_1" } }, stripe: { "accounts/acct_1": { id: "acct_1", charges_enabled: true, payouts_enabled: true, details_submitted: true } } });
  const r = res();
  await ticketsHandler({ env, fetchImpl: f })(post({ action: "payout_status", charges_enabled: true }), r);
  assert.equal(r.body.charges_enabled, true);
  assert.equal(JSON.parse(f.calls.find((c) => c.url.endsWith("/rpc/set_payout_account")).init.body).p_charges, true);
  const none = res();
  await ticketsHandler({ env, fetchImpl: apiFetch({ rpc: { my_payout_account: { linked: false } } }) })(post({ action: "payout_dashboard" }), none);
  assert.deepEqual([none.code, none.body.error], [404, "no_account"]);
});

test("refund: a host refund is the ticket price from the host's balance; TUNR's fee stays", async () => {
  const f = apiFetch({ rpc: { refund_ticket_check: { status: "ok", free: false, payment_intent: "pi_1", amount_cents: 5000 } }, stripe: { refunds: { id: "re_1" } } });
  const r = res();
  await ticketsHandler({ env, fetchImpl: f })(post({ action: "refund", order: ORDER.order_id }), r);
  assert.deepEqual(r.body, { ok: true });
  const b = form(f.calls.find((c) => c.url.includes("/v1/refunds")).init.body);
  assert.equal(b.get("amount"), "5000");
  assert.equal(b.get("reverse_transfer"), "true");
  assert.equal(b.get("refund_application_fee"), "false");
  const mark = f.calls.find((c) => c.url.endsWith("/rpc/mark_ticket_order_refunded"));
  assert.equal(mark.init.headers.Authorization, "Bearer service");
  const notHost = res();
  await ticketsHandler({ env, fetchImpl: apiFetch({ rpc: { refund_ticket_check: { status: "not_found" } } }) })(post({ action: "refund", order: ORDER.order_id }), notHost);
  assert.deepEqual([notHost.code, notHost.body.error], [404, "not_found"]);
});

test("a Stripe failure says so and records nothing", async () => {
  const f = apiFetch({ rpc: { refund_ticket_check: { status: "ok", free: false, payment_intent: "pi_1", amount_cents: 5000 } }, stripe: { refunds: new Error("Insufficient funds in the connected account") } });
  const r = res();
  await ticketsHandler({ env, fetchImpl: f })(post({ action: "refund", order: ORDER.order_id }), r);
  assert.deepEqual([r.code, r.body.error], [502, "stripe_failed"]);
  assert.match(r.body.detail, /Insufficient funds/);
  assert.equal(f.calls.some((c) => c.url.endsWith("/rpc/mark_ticket_order_refunded")), false);
});

test("cancelled meets: the daily job refunds in full (fee too), free ones just cancelled", async () => {
  const calls = [];
  const service = {
    rest: async (path, init) => {
      calls.push({ path, body: init?.body });
      if (path.endsWith("tickets_to_refund")) return [{ order_id: "o1", payment_intent: "pi_1", amount_cents: 5348, free: false }, { order_id: "o2", free: true, amount_cents: 0 }];
      return { status: "ok" };
    },
  };
  const f = apiFetch({ stripe: { refunds: { id: "re_1" } } });
  const out = await refundCancelledTickets(service, { env, fetchImpl: f });
  assert.deepEqual(out, { refunded: 2, failed: 0 });
  const b = form(f.calls[0].init.body);
  assert.equal(b.get("amount"), "5348");
  assert.equal(b.get("refund_application_fee"), "true");
  assert.equal(f.calls.length, 1, "no Stripe call for the free order");
  assert.equal(calls.filter((c) => c.path.endsWith("mark_ticket_order_refunded")).length, 2);
  const again = await refundCancelledTickets(service, { env, fetchImpl: apiFetch({ stripe: { refunds: new Error("Charge ch_1 has already been refunded.") } }) });
  assert.equal(again.refunded, 2, "already refunded in Stripe is marked done, not retried forever");
});

function signed(event, secret = "whsec_test", t = 1_800_000_000) {
  const raw = JSON.stringify(event);
  const sig = createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex");
  return { method: "POST", rawBody: raw, headers: { "stripe-signature": `t=${t},v1=${sig}` } };
}
async function hook(event, secret, e = env) {
  const calls = [];
  const f = async (url, init) => (calls.push({ url, body: JSON.parse(init.body) }), reply(200, { status: "ok" }));
  const r = res();
  await webhookHandler({ env: e, fetchImpl: f, now: () => 1_800_000_000 })(signed(event, secret), r);
  return { r, calls };
}

test("webhook: a paid ticket checkout pays the order (not a promoted meet)", async () => {
  const { calls } = await hook({ type: "checkout.session.completed", data: { object: { id: "cs_1", mode: "payment", payment_status: "paid", amount_total: 5348, currency: "usd", payment_intent: "pi_1", client_reference_id: "o1", metadata: { kind: "ticket", order_id: "o1" } } } });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /rpc\/pay_ticket_order$/);
  assert.deepEqual(calls[0].body, { p_order: "o1", p_session: "cs_1", p_payment_intent: "pi_1", p_amount_cents: 5348, p_currency: "usd" });
  const unpaid = await hook({ type: "checkout.session.completed", data: { object: { payment_status: "unpaid", client_reference_id: "o1", metadata: { kind: "ticket", order_id: "o1" } } } });
  assert.equal(unpaid.calls.length, 0);
});

test("webhook (146): the dollar amount is checked, even when the buyer paid in their own currency", async () => {
  const { calls } = await hook({ type: "checkout.session.completed", data: { object: { id: "cs_1", payment_status: "paid", amount_total: 4300, currency: "gbp", currency_conversion: { amount_total: 5348, source_currency: "usd" }, payment_intent: "pi_1", metadata: { kind: "ticket", order_id: "o1" } } } });
  assert.equal(calls[0].body.p_amount_cents, 5348, "US cents, not pence");
  assert.equal(calls[0].body.p_currency, "usd");
  const yen = await hook({ type: "checkout.session.completed", data: { object: { id: "cs_2", payment_status: "paid", amount_total: 800000, currency: "jpy", payment_intent: "pi_2", metadata: { kind: "ticket", order_id: "o1" } } } });
  assert.equal(yen.calls[0].body.p_currency, "jpy", "the database refuses anything but dollars");
});

test("webhook (146): a payment inside a host's own Stripe account never pays for anything of TUNR's", async () => {
  const s = { id: "cs_x", mode: "payment", payment_status: "paid", amount_total: 999999, currency: "usd", payment_intent: "pi_x" };
  const e = { ...env, STRIPE_CONNECT_WEBHOOK_SECRET: "whsec_connect" };
  for (const metadata of [{ kind: "ticket", order_id: "o1" }, { kind: "shop", order_id: "o1" }, { promotion_id: "p1" }]) {
    const { r, calls } = await hook({ type: "checkout.session.completed", account: "acct_host1", data: { object: { ...s, metadata } } }, "whsec_connect", e);
    assert.equal(r.code, 200);
    assert.equal(calls.length, 0, `ignored: ${JSON.stringify(metadata)}`);
  }
});

test("refunds (146): one refund per order however often it's asked (idempotency key); ticket checkouts are cards only", async () => {
  const f = apiFetch({ rpc: { refund_ticket_check: { status: "ok", free: false, payment_intent: "pi_1", amount_cents: 5000 } }, stripe: { refunds: { id: "re_1" } } });
  await ticketsHandler({ env, fetchImpl: f })(post({ action: "refund", order: ORDER.order_id }), res());
  await ticketsHandler({ env, fetchImpl: f })(post({ action: "refund", order: ORDER.order_id }), res());
  const keys = f.calls.filter((c) => c.url.includes("/v1/refunds")).map((c) => c.init.headers["Idempotency-Key"]);
  assert.equal(keys.length, 2);
  assert.ok(keys[0] && keys[0] === keys[1], "the same key both times, so Stripe refunds once");
  assert.match(keys[0], new RegExp(ORDER.order_id));
  const owner = res();
  await ticketsHandler({ env, fetchImpl: apiFetch({ rpc: { refund_ticket_check: { status: "owner_only" } } }) })(post({ action: "refund", order: ORDER.order_id }), owner);
  assert.deepEqual([owner.code, owner.body.error], [400, "owner_only"]);
  assert.match(ticketError("owner_only"), /owner/);
  const buy = apiFetch({ rpc: { start_ticket_order: ORDER }, stripe: { "checkout/sessions": { id: "cs_1", url: "https://checkout.stripe.com/x" } } });
  await ticketsHandler({ env, fetchImpl: buy })(post({ action: "buy", type: "22222222-2222-2222-2222-222222222222", qty: 2 }), res());
  const b = form(buy.calls.find((c) => c.url.includes("checkout/sessions")).init.body);
  assert.equal(b.get("payment_method_types[0]"), "card");
});

test("daily job (146): a refund Stripe refuses is noted (and goes to the back of the line); sold-out refunds say why", async () => {
  const calls = [];
  const service = {
    rest: async (path, init) => {
      calls.push({ path, body: init?.body ? JSON.parse(init.body) : null });
      if (path.endsWith("tickets_to_refund"))
        return [
          { order_id: "o1", payment_intent: "pi_1", amount_cents: 5348, free: false },
          { order_id: "o2", payment_intent: "pi_2", amount_cents: 2674, free: false, reason: "sold_out" },
        ];
      return { status: "ok" };
    },
  };
  let n = 0;
  const f = async (url, init) => (n++ === 0 ? reply(400, { error: { message: "This charge has a dispute" } }) : reply(200, { id: "re_2" }));
  const out = await refundCancelledTickets(service, { env, fetchImpl: f });
  assert.equal(out.refunded, 1);
  assert.equal(out.failed, 1);
  const noted = calls.find((c) => c.path.endsWith("note_ticket_refund_failed"));
  assert.deepEqual(noted.body, { p_order: "o1", p_error: "This charge has a dispute" });
  const mark = calls.find((c) => c.path.endsWith("mark_ticket_order_refunded"));
  assert.equal(mark.body.p_order, "o2");
  assert.match(mark.body.p_reason, /sold out/);
});

test("webhook: a host's account update, also from the Connect endpoint's own secret", async () => {
  const ev = { type: "account.updated", account: "acct_1", data: { object: { id: "acct_1", charges_enabled: true, payouts_enabled: false, details_submitted: true } } };
  const { calls } = await hook(ev);
  assert.deepEqual(calls[0].body, { p_account: "acct_1", p_charges: true, p_payouts: false, p_details: true });
  const connect = await hook(ev, "whsec_connect", { ...env, STRIPE_CONNECT_WEBHOOK_SECRET: "whsec_connect" });
  assert.match(connect.calls[0].url, /sync_payout_account/);
  const forged = await hook(ev, "whsec_wrong", { ...env, STRIPE_CONNECT_WEBHOOK_SECRET: "whsec_connect" });
  assert.equal(forged.r.code, 400, "any other secret is refused");
});

test("words: prices, fees, what's left", () => {
  assert.equal(money(0), "Free");
  assert.equal(money(2500), "$25");
  assert.equal(money(2550), "$25.50");
  assert.equal(exactMoney(174), "$1.74");
  assert.deepEqual(orderCost({ price_cents: 2500, fee_cents: 174 }, 2), { ticket: 5000, fee: 348, total: 5348 });
  assert.equal(priceLine({ price_cents: 2500, fee_cents: 174 }), "$25.00 + $1.74 fee");
  assert.equal(priceLine({ price_cents: 0, fee_cents: 0 }), "Free");
  assert.equal(leftLine({ left: 0 }), "Sold out");
  assert.equal(leftLine({ left: 4 }), "4 left");
  assert.equal(leftLine({ left: 40 }), "");
  assert.equal(leftLine({ left: null }), "");
});

test("codes: from a scanned QR link or typed, look-alikes never valid", () => {
  assert.equal(ticketUrl("K7Q2M9XR4P", "https://tunr.app"), "https://tunr.app/?ticket=K7Q2M9XR4P");
  assert.equal(codeFrom("https://tunr.app/?ticket=K7Q2M9XR4P"), "K7Q2M9XR4P");
  assert.equal(codeFrom(" k7q2-m9xr-4p "), "K7Q2M9XR4P", "any case, dashes and spaces ignored");
  assert.equal(codeFrom("K7Q2M9XR40"), "", "0 and O aren't used, so it's a typo");
  assert.equal(codeFrom("https://evil.example/?x=1"), "");
  assert.equal(codeFrom(""), "");
});

test("the gate says it big, and errors say why", () => {
  assert.equal(gateResult({ status: "ok", holder: "jay", type: "Show car", checked_in: 3, total: 60 }).title, "✅ ADMIT");
  assert.equal(gateResult({ status: "ok", holder: "jay", type: "Show car", checked_in: 3, total: 60 }).count, "3 of 60 in");
  assert.match(gateResult({ status: "used", holder: "jay", at: "2026-12-05T19:05:00Z" }).title, /ALREADY USED/);
  assert.match(gateResult({ status: "void" }).title, /REFUNDED/);
  assert.match(gateResult({ status: "not_found" }).title, /NOT A TICKET FOR YOUR MEET/);
  assert.match(ticketError("payouts_needed"), /Set up payouts/);
  assert.equal(ticketError("odd_thing", "Couldn't save the ticket."), "Couldn't save the ticket. (odd thing)");
  assert.match(payoutLine({ linked: false }), /Set up payouts/);
  assert.match(payoutLine({ linked: true, charges_enabled: true, payouts_enabled: true }), /Payouts are set up/);
  assert.match(payoutLine({ linked: true, details_submitted: true }), /checking your details/);
});

test("polish (152): wrong meet at the gate, the meet's own time, thousands", async () => {
  const { gateResult: g, ticketWhen, exactMoney: m } = await import("../src/lib/ticketRules.js");
  assert.match(g({ status: "wrong_meet", event_title: "West Show", type: "Spectator" }).title, /WRONG MEET/);
  assert.match(g({ status: "wrong_meet", event_title: "West Show" }).line, /for West Show/);
  assert.match(g({ status: "ok", holder: "jay", type: "Show car", event_title: "Spring Show" }).line, /Spring Show/);
  assert.equal(ticketWhen("2026-12-19T17:00:00Z", "America/Los_Angeles"), "Sat, Dec 19, 9:00 AM");
  assert.equal(ticketWhen("2026-12-19T17:00:00Z", null), "Sat, Dec 19, 12:00 PM");
  assert.equal(m(2841500), "$28,415.00");
});
