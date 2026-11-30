// Tickets (145_tickets.sql): the network side. Words and rules: ticketRules.js.
// Screens: MeetTickets.jsx (buy, on the meet), HostTickets.jsx (sell, refund),
// TicketGate.jsx (the gate), MyTickets.jsx, TicketsAdmin.jsx.
import { supabase } from "./supabase.js";
import { withReason, errorReason } from "./errors.js";
import { ticketError } from "./ticketRules.js";

export async function loadEventTickets(eventId) {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc("event_tickets", { p_event: eventId });
  if (error) throw new Error(withReason("Couldn't load tickets.", error));
  return data;
}

export async function saveTicketType(eventId, t) {
  const { data, error } = await supabase.rpc("save_ticket_type", {
    p_event: eventId,
    p_id: t.id || null,
    p_name: t.name,
    p_price_cents: Math.round(Number(t.price || 0) * 100),
    p_capacity: t.capacity === "" || t.capacity == null ? null : Math.floor(Number(t.capacity)),
    p_sales_end: t.sales_end || null,
    p_active: t.active !== false,
    p_description: t.description || null,
  });
  if (error) throw new Error(withReason("Couldn't save the ticket.", error));
  if (data?.status !== "ok") throw new Error(ticketError(data?.status, "Couldn't save the ticket."));
  return data;
}

export async function loadMyTickets() {
  const { data, error } = await supabase.rpc("my_tickets");
  if (error) throw new Error(withReason("Couldn't load your tickets.", error));
  return data || [];
}

export async function loadHostSales(eventId) {
  const { data, error } = await supabase.rpc("host_ticket_sales", { p_event: eventId });
  if (error) throw new Error(withReason("Couldn't load ticket sales.", error));
  if (data?.status !== "ok") throw new Error(ticketError(data?.status, "Couldn't load ticket sales."));
  return data;
}

// eventId: at this meet's gate, a ticket for another meet is "wrong meet" (152).
export async function scanTicket(code, eventId = null) {
  const { data, error } = await supabase.rpc("scan_ticket", { p_code: code, p_event: eventId });
  if (error) throw new Error(withReason("Couldn't check that ticket.", error));
  return data;
}

export async function loadPayoutAccount() {
  const { data, error } = await supabase.rpc("my_payout_account");
  if (error) throw new Error(withReason("Couldn't load your payouts.", error));
  return data;
}

// api/tickets: Stripe for payouts, buying and refunds.
async function api(body, what) {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new Error(ticketError("not_signed_in"));
  let r, res;
  try {
    r = await fetch("/api/tickets", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    res = await r.json().catch(() => ({}));
  } catch (e) {
    throw new Error(`Couldn't reach TUNR. (${errorReason(e)})`);
  }
  if (!r.ok) {
    const extra = res?.error === "sold_out" && res?.left > 0 ? ` Only ${res.left} left.` : "";
    throw new Error(ticketError(res?.error || `status_${r.status}`, what) + extra);
  }
  return res;
}
const go = (res) => {
  if (res?.url) window.location.href = res.url;
  return res;
};

export const setUpPayouts = () => api({ action: "payouts" }, "Couldn't open Stripe.").then(go);
export const refreshPayouts = () => api({ action: "payout_status" }, "Couldn't check your payouts.");
export const openPayoutDashboard = () => api({ action: "payout_dashboard" }, "Couldn't open your Stripe dashboard.").then(go);
// Resolves { free: true } for free tickets; otherwise goes to Stripe Checkout.
export const buyTickets = (typeId, qty) => api({ action: "buy", type: typeId, qty }, "Couldn't start the checkout.").then(go);
export const refundOrder = (orderId) => api({ action: "refund", order: orderId }, "Couldn't refund that order.");

// ---------- admin ----------
export async function loadTicketStats() {
  const { data, error } = await supabase.rpc("admin_ticket_stats");
  if (error) throw new Error(withReason("Couldn't load ticket totals.", error));
  return data;
}
export async function saveTicketSettings(s) {
  const { data, error } = await supabase.rpc("admin_set_ticket_settings", { p_fee_fixed_cents: s.fee_fixed_cents, p_fee_percent: s.fee_percent, p_max_per_order: s.max_per_order, p_open: s.open });
  if (error) throw new Error(withReason("Couldn't save the ticket settings.", error));
  if (data?.status !== "ok") throw new Error("Those numbers are out of range: fee $0–$10 + 0–20%, 1–50 tickets an order.");
}
