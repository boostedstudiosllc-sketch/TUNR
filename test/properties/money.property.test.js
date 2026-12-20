// Money (Stripe): nothing is honoured unless Stripe really sent it and it was
// really paid, and TUNR never asks for a payment it can't keep.
// Bugs covered (docs/BUG_INVENTORY.md): host-account events paying for
// orders, US dollars only, card-only checkout, refunds idempotent (8f32e40 /
// 146); a failed renewal giving a free month and late "incomplete" events
// (123, checked in SQL); shop checkouts card only and expiring (126).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { fc, check, checkAsync } from "./_fc.js";
import { verifyStripeSignature, paidAmount, membershipFromSubscription, createTicketCheckout, createShopCheckout, createRefund, formEncode } from "../../api/_lib/stripe.js";
import { createHandler } from "../../api/_routes/stripe-webhook.js";

const SECRET = "whsec_test_secret";
const NOW = 1_800_000_000;
const sign = (body, t = NOW, secret = SECRET) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;

test("signatures: a real one within 5 minutes passes; any change to the body, the time, the secret or the signature fails; junk never throws", async () => {
  await check(
    fc.property(fc.string({ maxLength: 200 }), fc.integer({ min: -600, max: 600 }), fc.constantFrom("body", "time", "secret", "sig", "none"), (body, skew, change) => {
      const t = NOW + skew;
      let header = sign(body, t);
      let b = body;
      if (change === "body") b = body + " ";
      if (change === "secret") header = sign(body, t, "whsec_other");
      if (change === "time") header = header.replace(`t=${t}`, `t=${t + 1}`);
      if (change === "sig") header = header.slice(0, -1) + (header.endsWith("0") ? "1" : "0");
      const ok = verifyStripeSignature(b, header, SECRET, NOW);
      assert.equal(ok, change === "none" && Math.abs(skew) <= 300, JSON.stringify({ change, skew }));
      return true;
    }),
    1500
  );
  await check(fc.property(fc.string(), fc.string(), (body, header) => verifyStripeSignature(body, header, SECRET, NOW) === false), 1500);
});

// Any event Stripe might send, from TUNR's account or a host's.
const meta = fc.record({ kind: fc.constantFrom("ticket", "shop", "membership", "local_shop", "promotion", undefined), order_id: fc.option(fc.uuid()), user_id: fc.option(fc.uuid()), shop_id: fc.option(fc.uuid()), promotion_id: fc.option(fc.uuid()) }, { requiredKeys: [] });
const object = fc.record({
  id: fc.constantFrom("cs_1", "sub_1", "acct_1", "pi_1"),
  mode: fc.constantFrom("payment", "subscription"),
  payment_status: fc.constantFrom("paid", "unpaid", "no_payment_required", undefined),
  status: fc.constantFrom("active", "past_due", "incomplete", "canceled"),
  amount_total: fc.integer({ min: 0, max: 100000 }),
  currency: fc.constantFrom("usd", "USD", "eur", "gbp"),
  metadata: meta,
  client_reference_id: fc.option(fc.uuid()),
}, { requiredKeys: [] });
const event = fc.record({
  type: fc.constantFrom("checkout.session.completed", "checkout.session.expired", "checkout.session.async_payment_succeeded", "customer.subscription.updated", "customer.subscription.deleted", "account.updated", "payment_intent.succeeded", "charge.refunded"),
  account: fc.option(fc.constantFrom("acct_host1", "acct_host2"), { freq: 2 }),
  created: fc.constant(NOW - 5),
  data: object.map((o) => ({ object: o })),
});
const PAYS = ["pay_ticket_order", "pay_order", "activate_promotion", "sync_membership", "sync_local_shop_billing"];

async function deliver(ev, { header = null } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ fn: String(url).split("/rpc/")[1], args: JSON.parse(init.body) });
    return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
  };
  const env = { STRIPE_WEBHOOK_SECRET: SECRET, VITE_SUPABASE_URL: "https://p.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service" };
  const raw = JSON.stringify(ev);
  const res = { statusCode: 0, body: null, setHeader() {} };
  res.status = (c) => ((res.statusCode = c), res);
  res.json = (b) => ((res.body = b), res);
  await createHandler({ env, fetchImpl, now: () => NOW })({ method: "POST", headers: { "stripe-signature": header ?? sign(raw) }, rawBody: raw }, res);
  return { res, calls };
}

test("webhook: an event from a host's own Stripe account never pays for an order, a listing, a membership or a promotion", async () => {
  await checkAsync(
    fc.asyncProperty(event.filter((e) => e.account), async (ev) => {
      const { res, calls } = await deliver(ev);
      assert.equal(res.statusCode, 200);
      assert.deepEqual(calls.filter((c) => PAYS.includes(c.fn)), [], `${ev.type} from ${ev.account}`);
      if (ev.type !== "account.updated") assert.equal(calls.length, 0);
      return true;
    }),
    400
  );
});

test("webhook: nothing is paid for unless Stripe says the checkout was paid, and ticket payments always carry their currency (US dollars only, in the database)", async () => {
  await checkAsync(
    fc.asyncProperty(event.map((e) => ({ ...e, account: null })), async (ev) => {
      const { calls } = await deliver(ev);
      const s = ev.data.object;
      for (const c of calls) {
        if (["pay_ticket_order", "pay_order", "activate_promotion"].includes(c.fn)) {
          assert.equal(ev.type, "checkout.session.completed");
          assert.equal(s.payment_status, "paid", `${c.fn} for ${s.payment_status}`);
        }
        if (c.fn === "pay_ticket_order") assert.equal(c.args.p_currency, String(s.currency).toLowerCase());
        if (c.fn === "sync_membership" && ev.type === "checkout.session.completed") assert.ok(["paid", "no_payment_required"].includes(s.payment_status));
      }
      assert.ok(calls.length <= 1, "one database call per event");
      return true;
    }),
    600
  );
});

test("webhook: a forged, stale or missing signature is turned away before anything happens", async () => {
  await checkAsync(
    fc.asyncProperty(event, fc.oneof(fc.constant(""), fc.string(), fc.constant(`t=${NOW - 400},v1=00`), fc.constant(`t=${NOW},v1=zz`)), async (ev, header) => {
      const { res, calls } = await deliver(ev, { header: header || "none" });
      assert.deepEqual([res.statusCode, res.body?.error, calls.length], [400, "bad_signature", 0]);
      return true;
    }),
    300
  );
});

test("paid amounts: the currency is always lower case, and a converted payment reports what TUNR's account received", async () => {
  await check(
    fc.property(fc.integer({ min: 0, max: 1e6 }), fc.constantFrom("usd", "USD", "eur", "Gbp"), fc.option(fc.record({ amount_total: fc.integer({ min: 0, max: 1e6 }), source_currency: fc.constantFrom("usd", "USD") })), (amount, currency, conv) => {
      const p = paidAmount({ amount_total: amount, currency, currency_conversion: conv });
      assert.equal(p.currency, p.currency?.toLowerCase());
      assert.equal(p.amountCents, conv ? conv.amount_total : amount);
      return true;
    }),
    300
  );
});

test("memberships: a deleted subscription always reads as canceled, and the paid-until date is Stripe's period end", async () => {
  await check(
    fc.property(fc.constantFrom("customer.subscription.updated", "customer.subscription.deleted", "customer.subscription.created"), fc.constantFrom("active", "past_due", "incomplete", "trialing"), fc.integer({ min: 1.7e9, max: 2.1e9 }), fc.boolean(), (type, status, end, onItem) => {
      const sub = { id: "sub_1", status, metadata: { user_id: "u" }, ...(onItem ? { items: { data: [{ current_period_end: end }] } } : { current_period_end: end }) };
      const m = membershipFromSubscription(sub, type);
      assert.equal(m.p_status, type === "customer.subscription.deleted" ? "canceled" : status);
      assert.equal(m.p_until, new Date(end * 1000).toISOString());
      return true;
    }),
    300
  );
});

const capture = () => {
  const sent = [];
  const fetchImpl = async (url, init) => {
    sent.push({ url: String(url), body: init.body || "", headers: init.headers });
    return new Response(JSON.stringify({ id: "x", url: "https://checkout.stripe.com/x" }), { status: 200 });
  };
  return { sent, fetchImpl };
};

test("checkouts: tickets and merch are card only, in US dollars, and expire after about half an hour", async () => {
  await checkAsync(
    fc.asyncProperty(fc.integer({ min: 1, max: 10 }), fc.integer({ min: 100, max: 50000 }), fc.integer({ min: 1.7e12, max: 2.0e12 }), async (qty, cents, nowMs) => {
      const a = capture();
      await createTicketCheckout({ secretKey: "sk", fetchImpl: a.fetchImpl, now: () => nowMs, order: { order_id: "o", event_id: "e", qty, unit_cents: cents, fee_cents: 99, stripe_account: "acct_1" }, successUrl: "https://t/s", cancelUrl: "https://t/c" });
      const b = capture();
      await createShopCheckout({ secretKey: "sk", fetchImpl: b.fetchImpl, now: () => nowMs, orderId: "o", lines: [{ qty, unit_cents: cents, name: "Tee", size: "L" }], shippingCents: 500, successUrl: "https://t/s", cancelUrl: "https://t/c" });
      for (const { body } of [...a.sent, ...b.sent]) {
        const f = new URLSearchParams(body);
        assert.equal(f.get("payment_method_types[0]"), "card");
        assert.equal(f.get("payment_method_types[1]"), null, "card only");
        for (const [k, v] of f) if (/currency\]$/.test(k)) assert.equal(v, "usd", k);
        const exp = Number(f.get("expires_at"));
        assert.ok(exp > nowMs / 1000 + 29 * 60 && exp <= nowMs / 1000 + 32 * 60, `expires in ${(exp - nowMs / 1000) / 60} min`);
      }
      return true;
    }),
    100
  );
});

test("refunds: the same order always asks Stripe with the same idempotency key (a double tap or retry is one refund)", async () => {
  await checkAsync(
    fc.asyncProperty(fc.uuid(), fc.integer({ min: 1, max: 1e5 }), fc.boolean(), async (orderId, cents, fee) => {
      const keys = [];
      for (let i = 0; i < 2; i++) {
        const c = capture();
        await createRefund({ secretKey: "sk", fetchImpl: c.fetchImpl, paymentIntent: "pi_1", amountCents: cents, refundFee: fee, orderId });
        keys.push(c.sent[0].headers["Idempotency-Key"]);
      }
      assert.ok(keys[0] && keys[0] === keys[1]);
      return true;
    }),
    100
  );
});

test("form encoding: nested fields round-trip through Stripe's bracket format", async () => {
  await check(
    fc.property(fc.dictionary(fc.stringMatching(/^[a-z_]{1,8}$/), fc.oneof(fc.string({ maxLength: 20 }), fc.integer(), fc.dictionary(fc.stringMatching(/^[a-z0-9_]{1,6}$/), fc.string({ maxLength: 10 }), { maxKeys: 3 })), { maxKeys: 5 }), (obj) => {
      const f = new URLSearchParams(formEncode(obj));
      for (const [k, v] of Object.entries(obj)) {
        if (v && typeof v === "object") for (const [k2, v2] of Object.entries(v)) assert.equal(f.get(`${k}[${k2}]`), String(v2));
        else assert.equal(f.get(k), String(v));
      }
      return true;
    }),
    300
  );
});
