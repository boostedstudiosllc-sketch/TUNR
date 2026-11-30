// POST /api/tickets  (Authorization: Bearer <session>)
//   { action: "payouts" }            → Stripe's sign-up for the host's payout account (Connect Express)
//   { action: "payout_status" }      → re-reads the host's account from Stripe → { charges_enabled, ... }
//   { action: "payout_dashboard" }   → the host's own Stripe dashboard (payouts, balance)
//   { action: "buy", type, qty }     → Stripe Checkout for a ticket order, or { free: true } for free tickets
//   { action: "refund", order }      → a host refunds one order (the ticket price; TUNR keeps its fee)
//
// The database decides everything about money (start_ticket_order,
// refund_ticket_check, run as you); this only talks to Stripe and records
// what Stripe did with the service key.
//
// → 200 { url } | { free } | { ok } | { ...state }  ·  401 not_signed_in  ·  400 bad_request | <database status>
//   404 no_account  ·  409 sold_out  ·  502 stripe_failed | request_failed  ·  503 payments_not_set_up | not_configured

import { createConnectAccount, createAccountLink, createLoginLink, getAccount, accountState, createTicketCheckout, createRefund } from "../_lib/stripe.js";

const ACTIONS = ["payouts", "payout_status", "payout_dashboard", "buy", "refund"];
const CODES = { not_signed_in: 401, sold_out: 409, not_found: 404, limit: 409 };

export function createHandler({ env = process.env, fetchImpl = fetch, now = Date.now } = {}) {
  return async function handler(req, res) {
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return res.status(405).json({ error: "method_not_allowed" });
    }
    const supabaseUrl = (env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
    const anonKey = env.VITE_SUPABASE_ANON_KEY;
    const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY || "";
    if (!supabaseUrl || !anonKey || !serviceKey) return res.status(503).json({ error: "not_configured" });
    if (!env.STRIPE_SECRET_KEY) return res.status(503).json({ error: "payments_not_set_up" });
    const secretKey = env.STRIPE_SECRET_KEY;

    const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    if (!token) return res.status(401).json({ error: "not_signed_in" });
    const body = typeof req.body === "string" ? safeJson(req.body) : req.body || {};
    const action = ACTIONS.includes(body.action) ? body.action : "";
    if (!action) return res.status(400).json({ error: "bad_request" });

    const call = (key) => async (fn, args = {}) => {
      const r = await fetchImpl(`${supabaseUrl}/rest/v1/rpc/${fn}`, {
        method: "POST",
        headers: { apikey: anonKey, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify(args),
      });
      const data = await r.json().catch(() => null);
      if (!r.ok) throw Object.assign(new Error(data?.message || `status ${r.status}`), { code: "request_failed" });
      return data;
    };
    const asUser = call(token);
    const asServer = async (fn, args) => {
      const r = await fetchImpl(`${supabaseUrl}/rest/v1/rpc/${fn}`, {
        method: "POST",
        headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(args),
      });
      const data = await r.json().catch(() => null);
      if (!r.ok) throw Object.assign(new Error(data?.message || `status ${r.status}`), { code: "request_failed" });
      return data;
    };

    const userRes = await fetchImpl(`${supabaseUrl}/auth/v1/user`, { headers: { apikey: anonKey, Authorization: `Bearer ${token}` } });
    if (!userRes.ok) return res.status(401).json({ error: "not_signed_in" });
    const user = await userRes.json();
    const site = (env.SITE_URL || `https://${req.headers.host}`).replace(/\/+$/, "");

    try {
      if (action === "payouts" || action === "payout_status" || action === "payout_dashboard") {
        const mine = await asUser("my_payout_account");
        let account = mine?.account || null;
        if (action === "payouts" && !account) {
          const a = await stripe(() => createConnectAccount({ secretKey, fetchImpl, userId: user.id, email: user.email }));
          account = a.id;
          await asServer("set_payout_account", { p_user: user.id, p_account: account, ...accountState(a) });
        }
        if (!account) return res.status(404).json({ error: "no_account" });
        if (action === "payouts") {
          const link = await stripe(() => createAccountLink({ secretKey, fetchImpl, account, refreshUrl: `${site}/?payouts=retry`, returnUrl: `${site}/?payouts=back` }));
          return res.status(200).json({ url: link.url });
        }
        if (action === "payout_dashboard") {
          const link = await stripe(() => createLoginLink({ secretKey, fetchImpl, account }));
          return res.status(200).json({ url: link.url });
        }
        const a = await stripe(() => getAccount({ secretKey, fetchImpl, account }));
        await asServer("set_payout_account", { p_user: user.id, p_account: account, ...accountState(a) });
        return res.status(200).json({ charges_enabled: Boolean(a.charges_enabled), payouts_enabled: Boolean(a.payouts_enabled), details_submitted: Boolean(a.details_submitted) });
      }

      if (action === "buy") {
        const qty = Math.floor(Number(body.qty));
        if (typeof body.type !== "string" || !/^[0-9a-f-]{36}$/i.test(body.type) || !Number.isFinite(qty)) return res.status(400).json({ error: "bad_request" });
        const r = await asUser("start_ticket_order", { p_type: body.type, p_qty: qty });
        if (r?.status !== "ok") return res.status(CODES[r?.status] || 400).json({ error: r?.status || "request_failed", ...(r?.max ? { max: r.max } : {}), ...(r?.left != null ? { left: r.left } : {}) });
        if (r.free) return res.status(200).json({ free: true });
        const session = await stripe(() =>
          createTicketCheckout({ secretKey, fetchImpl, now, order: r, email: user.email, successUrl: `${site}/?tickets=paid`, cancelUrl: `${site}/?tickets=cancel&meet=${encodeURIComponent(r.event_id)}` })
        );
        return res.status(200).json({ url: session.url });
      }

      // refund
      if (typeof body.order !== "string" || !/^[0-9a-f-]{36}$/i.test(body.order)) return res.status(400).json({ error: "bad_request" });
      const c = await asUser("refund_ticket_check", { p_order: body.order });
      if (c?.status !== "ok") return res.status(CODES[c?.status] || 400).json({ error: c?.status || "request_failed" });
      if (c.free) {
        const f = await asUser("cancel_free_ticket_order", { p_order: body.order });
        return res.status(f?.status === "ok" ? 200 : 400).json(f?.status === "ok" ? { ok: true } : { error: f?.status });
      }
      await stripe(() => createRefund({ secretKey, fetchImpl, paymentIntent: c.payment_intent, amountCents: c.amount_cents, refundFee: false, orderId: body.order }));
      await asServer("mark_ticket_order_refunded", { p_order: body.order, p_refund_cents: c.amount_cents, p_reason: "The host refunded it." });
      return res.status(200).json({ ok: true });
    } catch (e) {
      return res.status(502).json({ error: e.code || "request_failed", detail: e.message });
    }
  };
}

async function stripe(fn) {
  try {
    return await fn();
  } catch (e) {
    throw Object.assign(e, { code: "stripe_failed" });
  }
}

function safeJson(s) {
  try {
    return JSON.parse(s);
  } catch {
    return {};
  }
}

// The daily job (api/_routes/daily.js): refund every paid order for a meet
// that was cancelled or taken down, and every payment TUNR couldn't honour
// (146: paid after a cancel, or after the seats were resold), in full, TUNR's fee too.
export async function refundCancelledTickets(service, { env = process.env, fetchImpl = fetch, limit = 50 } = {}) {
  const list = await service.rest("/rest/v1/rpc/tickets_to_refund", { method: "POST", body: "{}" });
  const out = { refunded: 0, failed: 0 };
  for (const o of (Array.isArray(list) ? list : []).slice(0, limit)) {
    try {
      if (!o.free) {
        if (!env.STRIPE_SECRET_KEY) throw new Error("payments_not_set_up");
        try {
          await createRefund({ secretKey: env.STRIPE_SECRET_KEY, fetchImpl, paymentIntent: o.payment_intent, amountCents: o.amount_cents, refundFee: true, orderId: o.order_id });
        } catch (e) {
          if (!/already been refunded|charge_already_refunded/i.test(e.message)) throw e;
        }
      }
      const why = o.reason === "sold_out" ? "It sold out before your payment came through." : "The meet was cancelled.";
      await service.rest("/rest/v1/rpc/mark_ticket_order_refunded", { method: "POST", body: JSON.stringify({ p_order: o.order_id, p_refund_cents: o.free ? 0 : o.amount_cents, p_reason: why }) });
      out.refunded++;
    } catch (e) {
      out.failed++;
      out.error = String(e?.message || e).slice(0, 200);
      // Tried again tomorrow, after the others (146), so it can't hold them up.
      try {
        await service.rest("/rest/v1/rpc/note_ticket_refund_failed", { method: "POST", body: JSON.stringify({ p_order: o.order_id, p_error: out.error }) });
      } catch (e2) {
        out.noteError = String(e2?.message || e2).slice(0, 200); // quiet: reported in the job's result with the refund error
      }
    }
  }
  return out;
}

export default createHandler();
