// Stripe, without the Stripe library: Checkout sessions over its REST API,
// and checking a webhook's signature (HMAC-SHA256 over "<timestamp>.<body>"
// with the webhook secret). Used by api/_routes/promote.js and api/_routes/stripe-webhook.js.

import { createHmac, timingSafeEqual } from "node:crypto";

// Stripe wants form fields: { a: { b: 1 } } → a[b]=1.
export function formEncode(obj, prefix = "") {
  const out = [];
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") out.push(formEncode(v, key));
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
  }
  return out.filter(Boolean).join("&");
}

export async function createCheckout({ secretKey, fetchImpl = fetch, amountCents, name, promotionId, successUrl, cancelUrl, email }) {
  const body = formEncode({
    mode: "payment",
    success_url: successUrl,
    cancel_url: cancelUrl,
    client_reference_id: promotionId,
    customer_email: email || undefined,
    metadata: { promotion_id: promotionId },
    payment_intent_data: { metadata: { promotion_id: promotionId } },
    line_items: { 0: { quantity: 1, price_data: { currency: "usd", unit_amount: amountCents, product_data: { name } } } },
  });
  const r = await fetchImpl("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: { Authorization: `Bearer ${secretKey}`, "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.url) throw new Error(data?.error?.message || `stripe ${r.status}`);
  return data;
}

async function stripePost(secretKey, fetchImpl, path, fields) {
  const r = await fetchImpl(`https://api.stripe.com/v1/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${secretKey}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: formEncode(fields),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.url) throw new Error(data?.error?.message || `stripe ${r.status}`);
  return data;
}

// Merch shop (124): one line per item at the database's price, shipping as
// a fixed rate, and Stripe collects the US shipping address.
export function createShopCheckout({ secretKey, fetchImpl = fetch, now = Date.now, orderId, lines, shippingCents, email, successUrl, cancelUrl }) {
  const items = {};
  lines.forEach((l, i) => {
    const size = l.size && l.size !== "One size" ? ` (${l.size})` : "";
    items[i] = { quantity: l.qty, price_data: { currency: "usd", unit_amount: l.unit_cents, product_data: { name: `${l.name}${size}` } } };
  });
  return stripePost(secretKey, fetchImpl, "checkout/sessions", {
    mode: "payment",
    success_url: successUrl,
    cancel_url: cancelUrl,
    client_reference_id: orderId,
    customer_email: email || undefined,
    metadata: { kind: "shop", order_id: orderId },
    // Cards only (no slow bank payments), and a short window so a cancelled
    // order can't be paid much later.
    payment_method_types: { 0: "card" },
    expires_at: Math.floor(now() / 1000) + 31 * 60,
    payment_intent_data: { metadata: { kind: "shop", order_id: orderId } },
    shipping_address_collection: { allowed_countries: { 0: "US" } },
    shipping_options: { 0: { shipping_rate_data: { type: "fixed_amount", display_name: shippingCents ? "Standard shipping" : "Free shipping", fixed_amount: { amount: shippingCents, currency: "usd" } } } },
    line_items: items,
  });
}

// Where a paid shop order goes (older and newer Stripe versions).
export function shippingFromSession(s) {
  const d = s?.collected_information?.shipping_details || s?.shipping_details || s?.shipping || null;
  return { name: d?.name || s?.customer_details?.name || null, address: d?.address || null };
}

// TUNR+ (122): a monthly or yearly subscription at the database's price.
// The member's id rides on the session and the subscription, so every
// webhook about it knows whose it is.
export function createMembershipCheckout({ secretKey, fetchImpl = fetch, userId, plan, amountCents, customer, email, successUrl, cancelUrl }) {
  return stripePost(secretKey, fetchImpl, "checkout/sessions", {
    mode: "subscription",
    success_url: successUrl,
    cancel_url: cancelUrl,
    client_reference_id: userId,
    customer: customer || undefined,
    customer_email: customer ? undefined : email || undefined,
    metadata: { kind: "membership", user_id: userId, plan },
    subscription_data: { metadata: { kind: "membership", user_id: userId, plan } },
    line_items: { 0: { quantity: 1, price_data: { currency: "usd", unit_amount: amountCents, recurring: { interval: plan }, product_data: { name: "TUNR+ membership" } } } },
  });
}

// Local shops (143): a monthly listing for an approved shop page.
export function createShopListingCheckout({ secretKey, fetchImpl = fetch, now = Date.now, userId, shopId, shopName, amountCents, customer, email, successUrl, cancelUrl }) {
  const metadata = { kind: "local_shop", user_id: userId, shop_id: shopId };
  return stripePost(secretKey, fetchImpl, "checkout/sessions", {
    mode: "subscription",
    success_url: successUrl,
    cancel_url: cancelUrl,
    client_reference_id: shopId,
    // Closes after ~30 minutes (Stripe's shortest), so a page sent back for
    // changes can't be paid from an old tab.
    expires_at: Math.floor(now() / 1000) + 31 * 60,
    customer: customer || undefined,
    customer_email: customer ? undefined : email || undefined,
    metadata,
    subscription_data: { metadata },
    line_items: { 0: { quantity: 1, price_data: { currency: "usd", unit_amount: amountCents, recurring: { interval: "month" }, product_data: { name: `TUNR shop listing: ${String(shopName || "").slice(0, 60)}` } } } },
  });
}

// What a listing's subscription event means (sync_local_shop_billing's args).
export function shopBillingFromSubscription(sub, eventType) {
  const m = membershipFromSubscription(sub, eventType);
  return { p_shop: sub?.metadata?.shop_id || null, p_status: m.p_status, p_until: m.p_until, p_cancel_at: m.p_cancel_at, p_customer: m.p_customer, p_subscription: m.p_subscription };
}

// Cancel a subscription now (a shop listing whose shop is gone).
export async function cancelSubscription({ secretKey, fetchImpl = fetch, subscription }) {
  const r = await fetchImpl(`https://api.stripe.com/v1/subscriptions/${encodeURIComponent(subscription)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${secretKey}` },
  });
  const data = await r.json().catch(() => ({}));
  // Already cancelled or gone: nothing left to charge.
  if (!r.ok && data?.error?.code !== "resource_missing" && !/already (been )?cancel/i.test(data?.error?.message || "")) throw new Error(data?.error?.message || `stripe ${r.status}`);
  return data;
}

// Does this customer already have a subscription that's running (or
// retrying a card)? Catches a second checkout before the webhook lands.
export async function hasLiveSubscription({ secretKey, fetchImpl = fetch, customer }) {
  const r = await fetchImpl(`https://api.stripe.com/v1/subscriptions?customer=${encodeURIComponent(customer)}&status=all&limit=10`, {
    headers: { Authorization: `Bearer ${secretKey}` },
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data?.error?.message || `stripe ${r.status}`);
  return (data.data || []).some((s) => ["active", "trialing", "past_due", "incomplete"].includes(s.status));
}

// Stripe's billing page: change card, switch plan, cancel.
export function createBillingPortal({ secretKey, fetchImpl = fetch, customer, returnUrl }) {
  return stripePost(secretKey, fetchImpl, "billing_portal/sessions", { customer, return_url: returnUrl });
}

// What a subscription event means for membership (sync_membership's args).
export function membershipFromSubscription(sub, eventType) {
  const item = sub?.items?.data?.[0];
  const until = sub?.current_period_end ?? item?.current_period_end ?? null;
  const cancelAt = sub?.cancel_at ?? (sub?.cancel_at_period_end ? until : null);
  const iso = (t) => (t ? new Date(t * 1000).toISOString() : null);
  return {
    p_user: sub?.metadata?.user_id || null,
    p_status: eventType === "customer.subscription.deleted" ? "canceled" : sub?.status || null,
    p_plan: item?.price?.recurring?.interval || sub?.metadata?.plan || null,
    p_until: iso(until),
    p_cancel_at: iso(cancelAt),
    p_customer: typeof sub?.customer === "string" ? sub.customer : sub?.customer?.id || null,
    p_subscription: sub?.id || null,
  };
}

// true when the Stripe-Signature header matches the raw body, signed in the
// last 5 minutes.
export function verifyStripeSignature(rawBody, header, secret, nowSec = Math.floor(Date.now() / 1000), toleranceSec = 300) {
  if (!header || !secret || typeof rawBody !== "string") return false;
  const parts = Object.fromEntries(
    String(header)
      .split(",")
      .map((p) => p.trim().split("="))
      .filter((kv) => kv.length === 2 && kv[0] === "t")
  );
  const t = Number(parts.t);
  if (!Number.isFinite(t) || Math.abs(nowSec - t) > toleranceSec) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  const sigs = String(header)
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p.startsWith("v1="))
    .map((p) => p.slice(3));
  // Not hex (forged or garbled): no match, rather than a crash.
  return sigs.some((s) => /^[0-9a-f]+$/i.test(s) && s.length === expected.length && timingSafeEqual(Buffer.from(s, "hex"), Buffer.from(expected, "hex")));
}

// The request body exactly as sent (signatures are over the raw bytes).
export async function readRawBody(req) {
  if (typeof req.rawBody === "string") return req.rawBody;
  if (Buffer.isBuffer(req.rawBody)) return req.rawBody.toString("utf8");
  const chunks = [];
  for await (const c of req) chunks.push(typeof c === "string" ? Buffer.from(c) : c);
  return Buffer.concat(chunks).toString("utf8");
}

// ---------- Tickets (145): Stripe Connect ----------
// Any Stripe call; throws Stripe's own message on an error.
async function stripeRequest(secretKey, fetchImpl, method, path, fields = null, idempotencyKey = null) {
  const r = await fetchImpl(`https://api.stripe.com/v1/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${secretKey}`,
      ...(fields ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    ...(fields ? { body: formEncode(fields) } : {}),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data?.error?.message || `stripe ${r.status}`);
  return data;
}

// A host's Express account (Stripe collects their ID and bank details).
export const createConnectAccount = ({ secretKey, fetchImpl = fetch, userId, email }) =>
  stripeRequest(secretKey, fetchImpl, "POST", "accounts", {
    type: "express",
    country: "US",
    email: email || undefined,
    capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
    business_profile: { mcc: "7999", product_description: "Car meet and car show tickets sold on TUNR" },
    metadata: { kind: "tunr_host", user_id: userId },
  });

export const createAccountLink = ({ secretKey, fetchImpl = fetch, account, refreshUrl, returnUrl }) =>
  stripeRequest(secretKey, fetchImpl, "POST", "account_links", { account, refresh_url: refreshUrl, return_url: returnUrl, type: "account_onboarding" });

// The host's own Stripe dashboard (payouts, balance).
export const createLoginLink = ({ secretKey, fetchImpl = fetch, account }) =>
  stripeRequest(secretKey, fetchImpl, "POST", `accounts/${encodeURIComponent(account)}/login_links`);

export const getAccount = ({ secretKey, fetchImpl = fetch, account }) => stripeRequest(secretKey, fetchImpl, "GET", `accounts/${encodeURIComponent(account)}`);

// What an account's state means for set_payout_account / sync_payout_account.
export const accountState = (a) => ({ p_charges: Boolean(a?.charges_enabled), p_payouts: Boolean(a?.payouts_enabled), p_details: Boolean(a?.details_submitted) });

// The buyer pays the ticket and TUNR's fee as two lines; the ticket money
// goes to the host's account (a destination charge) and TUNR keeps the fee
// (application_fee_amount). Closes after ~30 minutes, when the seats are let go.
export const createTicketCheckout = ({ secretKey, fetchImpl = fetch, now = Date.now, order, email, successUrl, cancelUrl }) =>
  stripeRequest(secretKey, fetchImpl, "POST", "checkout/sessions", {
    mode: "payment",
    success_url: successUrl,
    cancel_url: cancelUrl,
    client_reference_id: order.order_id,
    customer_email: email || undefined,
    expires_at: Math.floor(now() / 1000) + 30 * 60 + 30,
    // Cards only: a slow bank payment would finish after the seats are let go
    // (and checkout.session.async_payment_succeeded isn't handled).
    payment_method_types: { 0: "card" },
    metadata: { kind: "ticket", order_id: order.order_id, event_id: order.event_id },
    payment_intent_data: {
      application_fee_amount: order.fee_cents * order.qty,
      transfer_data: { destination: order.stripe_account },
      metadata: { kind: "ticket", order_id: order.order_id },
    },
    line_items: {
      0: { quantity: order.qty, price_data: { currency: "usd", unit_amount: order.unit_cents, product_data: { name: `${String(order.ticket_name || "Ticket").slice(0, 40)}: ${String(order.event_title || "").slice(0, 80)}` } } },
      1: { quantity: order.qty, price_data: { currency: "usd", unit_amount: order.fee_cents, product_data: { name: "TUNR service fee" } } },
    },
  });

// A refund: from the host's balance (reverse_transfer); TUNR's fee back too
// only when refundFee (a cancelled meet). The idempotency key makes a double
// tap, two tabs, or a retry after a lost answer one refund, not two.
export const createRefund = ({ secretKey, fetchImpl = fetch, paymentIntent, amountCents, refundFee = false, orderId }) =>
  stripeRequest(
    secretKey,
    fetchImpl,
    "POST",
    "refunds",
    {
      payment_intent: paymentIntent,
      amount: amountCents,
      reverse_transfer: true,
      refund_application_fee: refundFee,
      metadata: { kind: "ticket", order_id: orderId },
    },
    `tunr-ticket-refund-${orderId}-${amountCents}-${refundFee ? "full" : "ticket"}`
  );

// What a paid Checkout session paid, in US cents: with Stripe's Adaptive
// Pricing the buyer may pay in their own currency, and the dollar amount is
// in currency_conversion. → { amountCents, currency }
export function paidAmount(s) {
  const c = s?.currency_conversion;
  if (c && c.source_currency && c.amount_total != null) return { amountCents: c.amount_total, currency: String(c.source_currency).toLowerCase() };
  return { amountCents: s?.amount_total ?? null, currency: s?.currency ? String(s.currency).toLowerCase() : null };
}
