// POST /api/local-shop  (Authorization: Bearer <session>)
//   { action: "pay" }    → Stripe Checkout for your approved shop's monthly listing
//   { action: "manage" } → Stripe's billing page (card, cancel)
//
// The database says whether you can pay and the price (start_local_shop_listing,
// run as you); Stripe tells api/_routes/stripe-webhook.js when it's paid or changes.
//
// → 200 { url }  ·  401 not_signed_in  ·  400 bad_request  ·  404 no_shop | no_subscription
//   403 not_approved  ·  409 already  ·  502 stripe_failed | request_failed
//   503 payments_not_set_up (no STRIPE_SECRET_KEY) | billing_page_not_set_up

import { createShopListingCheckout, createBillingPortal, hasLiveSubscription } from "../_lib/stripe.js";

const CODES = { not_signed_in: 401, no_shop: 404, not_approved: 403, already: 409 };

export function createHandler({ env = process.env, fetchImpl = fetch } = {}) {
  return async function handler(req, res) {
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return res.status(405).json({ error: "method_not_allowed" });
    }
    const supabaseUrl = (env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
    const anonKey = env.VITE_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !anonKey) return res.status(503).json({ error: "not_configured" });
    if (!env.STRIPE_SECRET_KEY) return res.status(503).json({ error: "payments_not_set_up" });

    const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    if (!token) return res.status(401).json({ error: "not_signed_in" });
    const body = typeof req.body === "string" ? safeJson(req.body) : req.body || {};
    const action = body.action === "pay" || body.action === "manage" ? body.action : "";
    if (!action) return res.status(400).json({ error: "bad_request" });

    const supa = (path, init = {}) =>
      fetchImpl(`${supabaseUrl}${path}`, { ...init, headers: { apikey: anonKey, Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers || {}) } });
    const userRes = await supa("/auth/v1/user");
    if (!userRes.ok) return res.status(401).json({ error: "not_signed_in" });
    const user = await userRes.json();
    const site = (env.SITE_URL || `https://${req.headers.host}`).replace(/\/+$/, "");

    if (action === "manage") {
      // Your own shop's customer (as you); the id never leaves the server.
      const cRes = await supa("/rest/v1/rpc/my_local_shop_customer", { method: "POST", body: "{}" });
      const customer = cRes.ok ? await cRes.json().catch(() => null) : null;
      if (!customer || typeof customer !== "string") return res.status(404).json({ error: "no_subscription" });
      try {
        const portal = await createBillingPortal({ secretKey: env.STRIPE_SECRET_KEY, fetchImpl, customer, returnUrl: `${site}/?shop_listing=back` });
        return res.status(200).json({ url: portal.url });
      } catch (e) {
        if (/configuration/i.test(e.message)) return res.status(503).json({ error: "billing_page_not_set_up", detail: e.message });
        return res.status(502).json({ error: "stripe_failed", detail: e.message });
      }
    }

    const startRes = await supa("/rest/v1/rpc/start_local_shop_listing", { method: "POST", body: "{}" });
    const r = await startRes.json().catch(() => ({}));
    if (!startRes.ok) return res.status(502).json({ error: "request_failed", detail: r?.message || `status ${startRes.status}` });
    if (r.status !== "ok") return res.status(CODES[r.status] || 400).json({ error: r.status || "request_failed" });
    try {
      // Paid in another tab a moment ago (the database hasn't heard yet).
      if (r.customer && (await hasLiveSubscription({ secretKey: env.STRIPE_SECRET_KEY, fetchImpl, customer: r.customer }))) {
        return res.status(409).json({ error: "already" });
      }
      const session = await createShopListingCheckout({
        secretKey: env.STRIPE_SECRET_KEY,
        fetchImpl,
        userId: user.id,
        shopId: r.shop_id,
        shopName: r.name,
        amountCents: r.price_cents,
        customer: r.customer || null,
        email: user?.email,
        successUrl: `${site}/?shop_listing=paid`,
        cancelUrl: `${site}/?shop_listing=cancel`,
      });
      return res.status(200).json({ url: session.url });
    } catch (e) {
      return res.status(502).json({ error: "stripe_failed", detail: e.message });
    }
  };
}

function safeJson(s) {
  try {
    return JSON.parse(s);
  } catch {
    return {};
  }
}

export default createHandler();
