import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createHandler as shopHandler } from "../api/_routes/local-shop.js";
import { createHandler as webhookHandler } from "../api/_routes/stripe-webhook.js";
import { ROUTE_NAMES } from "../api/[route].js";
import { worksOn, garageMakes, shopError, ownerStatus, statsLine, shopSlide, formProblem, priceText, milesText, categoryOf, instagramUrl, phoneUrl } from "../src/lib/localShopRules.js";
import { safeLink } from "../src/lib/slides.js";

const env = { VITE_SUPABASE_URL: "https://p.supabase.co", VITE_SUPABASE_ANON_KEY: "anon", STRIPE_SECRET_KEY: "sk_test_x", SITE_URL: "https://tunr.app", STRIPE_WEBHOOK_SECRET: "whsec_test", SUPABASE_SERVICE_ROLE_KEY: "service" };
function res() {
  const r = { code: 0, body: null, headers: {} };
  r.status = (c) => ((r.code = c), r);
  r.json = (b) => ((r.body = b), r);
  r.setHeader = (k, v) => (r.headers[k] = v);
  return r;
}
const reply = (status, body) => ({ ok: status < 300, status, json: async () => body });
function apiFetch({ start = { status: "ok", shop_id: "s1", name: "Peach State Tint", price_cents: 3900, customer: null }, customer = null, subs = [], stripe = [200, { id: "cs_1", url: "https://checkout.stripe.com/c/pay/cs_1" }] } = {}) {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push({ url, init });
    if (url.endsWith("/auth/v1/user")) return reply(init.headers.Authorization === "Bearer good" ? 200 : 401, { id: "u1", email: "o@x.com" });
    if (url.endsWith("/rpc/start_local_shop_listing")) return reply(200, start);
    if (url.endsWith("/rpc/my_local_shop_customer")) return reply(200, customer);
    if (url.includes("api.stripe.com/v1/subscriptions")) return reply(200, { data: subs });
    if (url.includes("api.stripe.com")) return reply(stripe[0], stripe[1]);
    return reply(404, {});
  };
  f.calls = calls;
  return f;
}
const post = (body, token = "good") => ({ method: "POST", headers: { host: "tunr.app", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body });

test("the route is wired up", () => assert.ok(ROUTE_NAMES.includes("local-shop")));

test("pay: a monthly subscription at the database's price, tagged with the shop", async () => {
  const f = apiFetch();
  const r = res();
  await shopHandler({ env, fetchImpl: f })(post({ action: "pay" }), r);
  assert.equal(r.code, 200);
  const s = f.calls.find((c) => c.url.includes("checkout/sessions")).init.body;
  assert.match(s, /mode=subscription/);
  assert.match(s, /unit_amount%5D=3900/, "the price comes from the database");
  assert.match(s, /recurring%5D%5Binterval%5D=month/);
  assert.match(s, /subscription_data%5Bmetadata%5D%5Bshop_id%5D=s1/, "every subscription event knows which shop");
  assert.match(s, /subscription_data%5Bmetadata%5D%5Bkind%5D=local_shop/);
  assert.match(s, /success_url=https%3A%2F%2Ftunr.app%2F%3Fshop_listing%3Dpaid/);
});

test("pay: refused with the database's reason, and never twice", async () => {
  for (const [status, code] of [["not_approved", 403], ["no_shop", 404], ["already", 409]]) {
    const r = res();
    await shopHandler({ env, fetchImpl: apiFetch({ start: { status } }) })(post({ action: "pay" }), r);
    assert.deepEqual([r.code, r.body.error], [code, status]);
  }
  const f = apiFetch({ start: { status: "ok", shop_id: "s1", price_cents: 3900, customer: "cus_9" }, subs: [{ status: "active" }] });
  const r = res();
  await shopHandler({ env, fetchImpl: f })(post({ action: "pay" }), r);
  assert.deepEqual([r.code, r.body.error], [409, "already"], "paid in another tab a moment ago");
  assert.equal(f.calls.some((c) => c.url.includes("checkout/sessions")), false);
});

test("manage: the billing page for your own shop's customer only", async () => {
  const f = apiFetch({ customer: "cus_9", stripe: [200, { url: "https://billing.stripe.com/p/session/x" }] });
  const r = res();
  await shopHandler({ env, fetchImpl: f })(post({ action: "manage" }), r);
  assert.equal(r.body.url, "https://billing.stripe.com/p/session/x");
  assert.match(f.calls.find((c) => c.url.includes("billing_portal")).init.body, /customer=cus_9/);
  const none = res();
  await shopHandler({ env, fetchImpl: apiFetch({ customer: null }) })(post({ action: "manage" }), none);
  assert.deepEqual([none.code, none.body.error], [404, "no_subscription"]);
});

test("signed out, bad requests and no Stripe key say why", async () => {
  const a = res();
  await shopHandler({ env, fetchImpl: apiFetch() })(post({ action: "pay" }, null), a);
  assert.deepEqual([a.code, a.body.error], [401, "not_signed_in"]);
  const b = res();
  await shopHandler({ env, fetchImpl: apiFetch() })(post({ action: "free" }), b);
  assert.deepEqual([b.code, b.body.error], [400, "bad_request"]);
  const c = res();
  await shopHandler({ env: { ...env, STRIPE_SECRET_KEY: "" }, fetchImpl: apiFetch() })(post({ action: "pay" }), c);
  assert.deepEqual([c.code, c.body.error], [503, "payments_not_set_up"]);
});

function signed(event, t = 1_800_000_000) {
  const raw = JSON.stringify(event);
  const sig = createHmac("sha256", "whsec_test").update(`${t}.${raw}`).digest("hex");
  return { method: "POST", rawBody: raw, headers: { "stripe-signature": `t=${t},v1=${sig}` } };
}
async function hook(event) {
  const calls = [];
  const f = async (url, init) => (calls.push({ url, body: JSON.parse(init.body) }), reply(200, { status: "ok" }));
  const r = res();
  await webhookHandler({ env, fetchImpl: f, now: () => 1_800_000_000 })(signed(event), r);
  return { r, calls };
}

test("webhook: a listing's subscription events update that shop, not a membership", async () => {
  const { calls } = await hook({ type: "customer.subscription.updated", created: 1_800_000_000, data: { object: { id: "sub_1", status: "active", customer: "cus_9", current_period_end: 1_802_000_000, metadata: { kind: "local_shop", shop_id: "s1", user_id: "u1" } } } });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /rpc\/sync_local_shop_billing$/);
  assert.equal(calls[0].body.p_shop, "s1");
  assert.equal(calls[0].body.p_status, "active");
  assert.equal(calls[0].body.p_until, new Date(1_802_000_000 * 1000).toISOString());
  const del = await hook({ type: "customer.subscription.deleted", created: 1_800_000_000, data: { object: { id: "sub_1", status: "canceled", metadata: { kind: "local_shop", shop_id: "s1" } } } });
  assert.equal(del.calls[0].body.p_status, "canceled");
  const done = await hook({ type: "checkout.session.completed", created: 1_800_000_000, data: { object: { mode: "subscription", payment_status: "paid", customer: "cus_9", subscription: "sub_1", metadata: { kind: "local_shop", shop_id: "s1" } } } });
  assert.match(done.calls[0].url, /sync_local_shop_billing/);
  assert.equal(done.calls[0].body.p_status, "active");
  const unpaid = await hook({ type: "checkout.session.completed", created: 1_800_000_000, data: { object: { mode: "subscription", payment_status: "unpaid", metadata: { kind: "local_shop", shop_id: "s1" } } } });
  assert.equal(unpaid.calls.length, 0, "unpaid checkouts change nothing");
  const member = await hook({ type: "customer.subscription.updated", created: 1_800_000_000, data: { object: { id: "sub_2", status: "active", metadata: { kind: "membership", user_id: "u1" } } } });
  assert.match(member.calls[0].url, /sync_membership/, "TUNR+ still goes to memberships");
});

test("words: what a shop works on, prices, miles, kinds", () => {
  assert.equal(worksOn([]), "Works on every make");
  assert.equal(worksOn(["Honda"]), "Works on Honda");
  assert.equal(worksOn(["Honda", "Subaru", "Toyota"]), "Works on Honda, Subaru and Toyota");
  assert.equal(worksOn(["A", "B", "C", "D", "E", "F"]), "Works on A, B, C and 3 more");
  assert.equal(priceText(3900), "$39/month");
  assert.equal(priceText(2950), "$29.50/month");
  assert.equal(milesText(0.4), "under 1 mi");
  assert.equal(milesText(12.6), "13 mi");
  assert.equal(milesText(null), "");
  assert.equal(categoryOf("tint").label, "Window tint");
  assert.equal(categoryOf("casino").id, "other");
  assert.equal(instagramUrl("@peach.tint"), "https://instagram.com/peach.tint");
  assert.equal(phoneUrl("(404) 555-0100"), "tel:4045550100");
});

test("your garage's makes, main car first, no repeats", () => {
  assert.deepEqual(garageMakes([{ make: "Honda" }, { make: "Subaru", is_primary: true }, { make: "honda" }, { make: "" }]), ["Subaru", "Honda"]);
  assert.deepEqual(garageMakes(null), []);
});

test("errors say what went wrong, and unknown ones show their code", () => {
  assert.match(shopError("not_approved"), /approved before you can pay/);
  assert.match(shopError("paying"), /Cancel it in billing first/);
  assert.equal(shopError("weird_thing"), "Couldn't save your shop. (weird thing)");
  assert.equal(shopError(undefined, "Couldn't open billing."), "Couldn't open billing. (unknown)");
});

test("the owner sees where their page stands", () => {
  const now = Date.parse("2026-12-01T12:00:00Z");
  assert.match(ownerStatus({ shop: { status: "pending" } }, now).text, /Waiting for review/);
  assert.match(ownerStatus({ shop: { status: "rejected", review_note: "Add your street number" } }, now).text, /Add your street number/);
  assert.match(ownerStatus({ shop: { status: "approved" }, live: false }, now).text, /Start your monthly listing/);
  assert.match(ownerStatus({ shop: { status: "approved", paid_until: "2026-12-30T00:00:00Z" }, live: true, paying: true }, now).text, /Renews Dec 30/);
  assert.match(ownerStatus({ shop: { status: "approved", cancel_at: "2026-12-30T00:00:00Z" }, live: true, paying: true }, now).text, /until Dec 30.*cancelled/);
  assert.match(ownerStatus({ shop: { status: "approved", billing_status: "past_due" }, live: true, paying: true }, now).text, /Update your card/);
  assert.match(ownerStatus({ shop: { status: "approved", comp_until: "2027-01-15T00:00:00Z" }, live: true, paying: false }, now).text, /free until Jan 15/);
  assert.match(ownerStatus({ shop: { status: "paused", review_note: "Complaint" } }, now).text, /Paused by TUNR: Complaint/);
  assert.equal(ownerStatus({ shop: null }), null);
  assert.equal(statsLine({ views_30: 1, deals_30: 4, links_30: 0 }), "Last 30 days: 1 member viewed your page · 4 opened your deal · 0 tapped a link");
});

test("today's shop slide links to its page", () => {
  const s = shopSlide({ id: "abc-123", name: "Peach State Tint", banner_title: "Ceramic tint", banner_body: "15% off for TUNR members", for_your_car: true });
  assert.equal(s.link, "biz:abc-123");
  assert.equal(safeLink(s.link), null, "biz: links never come from admin slides, only from this");
  assert.match(s.kicker, /FOR YOUR CAR/);
  assert.equal(shopSlide(null), null);
});

test("the form points at the problem before saving", () => {
  const ok = { name: "Peach State Tint", category: "tint", address: "123 Main St", city: "Marietta, GA", deal_title: "15% off any tint" };
  assert.equal(formProblem(ok), "");
  assert.match(formProblem({ ...ok, deal_title: "" }), /deal/);
  assert.match(formProblem({ ...ok, website: "http://x.com" }), /https/);
  assert.match(formProblem({ ...ok, deal_code: "no spaces" }), /letters, numbers/);
  assert.match(formProblem({ ...ok, category: "" }), /kind of shop/);
});

test("today's shop takes a place in the Discover banner", async () => {
  const { buildSlides } = await import("../src/lib/slides.js");
  const shop = shopSlide({ id: "s1", name: "Peach State Tint", deal_title: "15% off" });
  const slides = buildSlides({ shop, now: Date.parse("2026-12-01T17:00:00Z") });
  assert.equal(slides[0].link, "biz:s1");
  assert.equal(buildSlides({ shop: null }).length, 0);
});
