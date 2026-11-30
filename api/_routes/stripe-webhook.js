// POST /api/stripe-webhook  (from Stripe; signed with STRIPE_WEBHOOK_SECRET)
//
// Promoted meets: when a Checkout payment completes, turns the promotion on
// (activate_promotion, with the service key; the database checks the amount
// paid covers the price and ignores repeats).
// Merch shop: a paid order is marked paid with its shipping address (pay_order).
// TUNR+: a finished subscription checkout and every customer.subscription.*
// event update the membership (sync_membership; older events are ignored).
// Local shops: the same for a shop's monthly listing (sync_local_shop_billing);
// a listing for a shop that no longer exists, or a second one for the same
// shop, is cancelled in Stripe.
// Tickets: a paid ticket order (pay_ticket_order, amount checked); a host's
// Stripe account changing (account.updated → sync_payout_account). Hosts'
// account events may come signed with STRIPE_CONNECT_WEBHOOK_SECRET.
// Anything else is acknowledged and ignored.
//
// → 200 { received: true, result? }  ·  400 bad_signature  ·  500 <function>_failed | stripe_cancel_failed (Stripe retries)
//   503 not_configured

import { accountState, paidAmount, verifyStripeSignature, readRawBody, membershipFromSubscription, shopBillingFromSubscription, shippingFromSession, cancelSubscription } from "../_lib/stripe.js";

export function createHandler({ env = process.env, fetchImpl = fetch, now = () => Math.floor(Date.now() / 1000) } = {}) {
  return async function handler(req, res) {
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return res.status(405).json({ error: "method_not_allowed" });
    }
    const url = (env.VITE_SUPABASE_URL || env.SUPABASE_URL || "").replace(/\/+$/, "");
    const key = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY || "";
    if (!env.STRIPE_WEBHOOK_SECRET || !url || !key) return res.status(503).json({ error: "not_configured" });

    const raw = await readRawBody(req);
    // Connected accounts' events (hosts' Stripe accounts, 145) can come from
    // a second endpoint with its own secret.
    const sig = req.headers["stripe-signature"];
    if (!verifyStripeSignature(raw, sig, env.STRIPE_WEBHOOK_SECRET, now()) && !(env.STRIPE_CONNECT_WEBHOOK_SECRET && verifyStripeSignature(raw, sig, env.STRIPE_CONNECT_WEBHOOK_SECRET, now()))) {
      return res.status(400).json({ error: "bad_signature" });
    }
    let event;
    try {
      event = JSON.parse(raw);
    } catch {
      return res.status(400).json({ error: "bad_body" });
    }
    const s = event?.data?.object || {};
    const rpc = async (fn, args, after = null) => {
      const r = await fetchImpl(`${url}/rest/v1/rpc/${fn}`, {
        method: "POST",
        headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify(args),
      });
      const result = await r.json().catch(() => null);
      // A 500 makes Stripe retry later; a database "no" (underpaid, unknown, stale) won't change on retry.
      if (!r.ok) return res.status(500).json({ error: `${fn}_failed`, detail: result?.message || `status ${r.status}` });
      if (after) {
        try {
          await after(result);
        } catch (e) {
          return res.status(500).json({ error: "stripe_cancel_failed", detail: e.message });
        }
      }
      return res.status(200).json({ received: true, result });
    };
    // A listing that's running for a shop that's gone (deleted mid-checkout, or
    // the owner's account closed), or a second one for a shop that's already
    // paying: cancel it so the card isn't charged again.
    const cancelOrphan = (subscription, status) => async (result) => {
      if (!["not_found", "duplicate"].includes(result?.status) || !subscription || !["active", "trialing", "past_due"].includes(status)) return;
      if (!env.STRIPE_SECRET_KEY) throw new Error("no STRIPE_SECRET_KEY to cancel an orphaned listing");
      await cancelSubscription({ secretKey: env.STRIPE_SECRET_KEY, fetchImpl, subscription });
    };
    const at = new Date((Number(event.created) || now()) * 1000).toISOString();

    // Events from hosts' own Stripe accounts (event.account, via the Connect
    // endpoint) only ever say the account changed. A payment there isn't
    // TUNR's, so it never pays for an order, a listing or a membership.
    if (event.account && event.type !== "account.updated") return res.status(200).json({ received: true });

    // Local shops (143): a shop's monthly listing started, renewed, changed or ended.
    if (/^customer\.subscription\.(created|updated|deleted)$/.test(event.type || "") && s.metadata?.kind === "local_shop") {
      const b = shopBillingFromSubscription(s, event.type);
      if (!b.p_shop) return res.status(200).json({ received: true });
      return rpc("sync_local_shop_billing", { ...b, p_event_at: at }, cancelOrphan(b.p_subscription, b.p_status));
    }
    if (event.type === "checkout.session.completed" && s.mode === "subscription" && s.metadata?.kind === "local_shop") {
      if (!s.metadata?.shop_id || (s.payment_status !== "paid" && s.payment_status !== "no_payment_required")) return res.status(200).json({ received: true });
      return rpc("sync_local_shop_billing", {
        p_shop: s.metadata.shop_id,
        p_status: "active",
        p_until: null,
        p_cancel_at: null,
        p_customer: typeof s.customer === "string" ? s.customer : null,
        p_subscription: typeof s.subscription === "string" ? s.subscription : null,
        p_event_at: at,
      }, cancelOrphan(typeof s.subscription === "string" ? s.subscription : null, "active"));
    }

    // TUNR+ (122): a subscription started, renewed, changed or ended.
    if (/^customer\.subscription\.(created|updated|deleted)$/.test(event.type || "")) {
      const m = membershipFromSubscription(s, event.type);
      if (s.metadata?.kind !== "membership" || !m.p_user) return res.status(200).json({ received: true });
      return rpc("sync_membership", { ...m, p_event_at: at });
    }
    if (event.type === "checkout.session.completed" && s.mode === "subscription") {
      const userId = s.metadata?.user_id || s.client_reference_id;
      if (s.metadata?.kind !== "membership" || !userId || (s.payment_status !== "paid" && s.payment_status !== "no_payment_required")) {
        return res.status(200).json({ received: true });
      }
      return rpc("sync_membership", {
        p_user: userId,
        p_status: "active",
        p_plan: s.metadata?.plan || null,
        p_until: null,
        p_cancel_at: null,
        p_customer: typeof s.customer === "string" ? s.customer : null,
        p_subscription: typeof s.subscription === "string" ? s.subscription : null,
        p_event_at: at,
      });
    }

    // Tickets (145): a paid ticket order (the amount must cover it).
    if (event.type === "checkout.session.completed" && s.metadata?.kind === "ticket") {
      if (s.payment_status !== "paid" || !s.metadata?.order_id) return res.status(200).json({ received: true });
      const paid = paidAmount(s);
      return rpc("pay_ticket_order", {
        p_order: s.metadata.order_id,
        p_session: s.id,
        p_payment_intent: typeof s.payment_intent === "string" ? s.payment_intent : s.payment_intent?.id || null,
        p_amount_cents: paid.amountCents,
        p_currency: paid.currency,
      });
    }
    // A host's Stripe account can now take payments (or can't any more).
    if (event.type === "account.updated" && /^acct_/.test(s.id || "")) {
      return rpc("sync_payout_account", { p_account: s.id, ...accountState(s) });
    }

    // Merch shop (124): a paid order, with where to ship it.
    if (event.type === "checkout.session.completed" && s.metadata?.kind === "shop") {
      if (s.payment_status !== "paid" || !s.metadata?.order_id) return res.status(200).json({ received: true });
      const ship = shippingFromSession(s);
      return rpc("pay_order", { p_id: s.metadata.order_id, p_session: s.id, p_amount_cents: s.amount_total, p_ship_name: ship.name, p_ship_address: ship.address });
    }

    // Promoted meets (120).
    const promotionId = s.metadata?.promotion_id || s.client_reference_id;
    if (event.type !== "checkout.session.completed" || s.payment_status !== "paid" || !promotionId) {
      return res.status(200).json({ received: true });
    }
    return rpc("activate_promotion", { p_id: promotionId, p_session: s.id, p_amount_cents: s.amount_total });
  };
}

export default createHandler();
