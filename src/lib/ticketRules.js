// Tickets (145_tickets.sql): money, words and codes for the screens. No
// database imports, so tests can load it.

export const money = (cents) => {
  const n = Number(cents || 0) / 100;
  return n === 0 ? "Free" : `$${n.toFixed(n % 1 ? 2 : 0)}`;
};
export const exactMoney = (cents) => `$${(Number(cents || 0) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// What an order of qty tickets of this type costs: { ticket, fee, total } in cents.
export function orderCost(type, qty = 1) {
  const q = Math.max(0, Math.floor(Number(qty) || 0));
  const ticket = Number(type?.price_cents || 0) * q;
  const fee = Number(type?.fee_cents || 0) * q;
  return { ticket, fee, total: ticket + fee };
}

// "$25.00 + $1.74 fee" / "Free".
export const priceLine = (type) => (Number(type?.price_cents) > 0 ? `${exactMoney(type.price_cents)} + ${exactMoney(type.fee_cents)} fee` : "Free");

export function leftLine(type) {
  if (!type) return "";
  if (type.left === 0) return "Sold out";
  if (type.left != null && type.left <= 10) return `${type.left} left`;
  return "";
}

// A ticket's QR: a link that opens TUNR at the gate (a host's phone camera works).
export const ticketUrl = (code, origin = typeof window !== "undefined" ? window.location.origin : "https://tunr.app") => `${origin}/?ticket=${encodeURIComponent(code)}`;

// A code typed in, or read from a scanned QR link.
export function codeFrom(text) {
  const s = String(text || "").trim();
  let raw = s;
  if (/^https?:\/\//i.test(s)) {
    try {
      raw = new URL(s).searchParams.get("ticket") || "";
    } catch (e) {
      raw = ""; // quiet: not a link we can read, so no code (the gate says so)
    }
  }
  const code = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return /^[A-Z2-9]{10}$/.test(code) ? code : "";
}

const ERRORS = {
  not_signed_in: "Sign in to get tickets.",
  unconfirmed: "Confirm your email first. Tap the link we emailed you.",
  bad_qty: "Pick how many tickets (up to the limit).",
  not_found: "That ticket isn't on sale any more.",
  not_on_sale: "Tickets aren't on sale right now.",
  sold_out: "Sold out, sorry.",
  limit: "That's the most tickets one person can get for this.",
  rate_limited: "Too many unfinished checkouts. Wait a bit and try again.",
  not_host: "Only the meet's hosts can do that.",
  recurring: "Tickets are for one-off meets and shows, not weekly or monthly meets.",
  meet_over: "This meet is over or cancelled, so tickets can't change.",
  bad_name: 'Name the ticket (2–40 characters, no swear words), like "Show car" or "Spectator".',
  bad_price: "Prices are free, or from $1 to $1,000.",
  bad_capacity: "The limit is a number from 1 up, or blank for no limit.",
  bad_description: "Keep the description under 140 characters.",
  payouts_needed: "Set up payouts first, so ticket money can reach you.",
  too_many: "A meet can have up to 8 kinds of tickets.",
  has_sales: "People have bought this ticket, so its price can't change. Add a new kind instead.",
  below_sold: "That's fewer than you've already sold.",
  not_paid: "That order isn't paid, so there's nothing to refund.",
  owner_only: "Only the person the ticket money went to can refund it (the meet's owner, from their Stripe account).",
  refund_due: "TUNR is already refunding that order in full. The buyer gets it back within a day.",
  no_account: "You haven't set up payouts yet.",
  payments_not_set_up: "Payments aren't switched on yet. Try again later.",
  stripe_failed: "Stripe didn't answer. Try again in a minute.",
  not_configured: "Tickets aren't set up on this server yet.",
};
export const ticketError = (code, what = "Couldn't do that.") => ERRORS[code] || `${what} (${String(code || "unknown").replace(/_/g, " ")})`;

// The gate's answer, in big words.
export function gateResult(r) {
  const who = r?.holder ? `@${r.holder}` : "Ticket holder";
  switch (r?.status) {
    case "ok":
      return { tone: "good", title: "✅ ADMIT", line: `${who} · ${r.type || "Ticket"}${r.event_title ? ` · ${r.event_title}` : ""}`, count: r.total ? `${r.checked_in} of ${r.total} in` : "" };
    case "wrong_meet":
      return { tone: "bad", title: "⛔ WRONG MEET", line: `This ticket is for ${r.event_title || "another meet"}${r.type ? ` (${r.type})` : ""}. Not let in.`, count: "" };
    case "used":
      return { tone: "bad", title: "⛔ ALREADY USED", line: `${who} · ${r.type || "Ticket"} · in at ${new Date(r.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`, count: "" };
    case "void":
      return { tone: "bad", title: "⛔ REFUNDED", line: `${r.type || "Ticket"}: this ticket was refunded or cancelled.`, count: "" };
    case "not_found":
      return { tone: "bad", title: "❓ NOT A TICKET FOR YOUR MEET", line: "Check the code, or the meet on their ticket.", count: "" };
    default:
      return { tone: "bad", title: "Couldn't check that ticket", line: ticketError(r?.status), count: "" };
  }
}

// Where a host's payouts stand.
export function payoutLine(p) {
  if (!p?.linked) return "Set up payouts to sell paid tickets. Stripe checks your ID and bank once; ticket money goes straight to you.";
  if (p.charges_enabled) return p.payouts_enabled ? "✅ Payouts are set up. Ticket money goes to your bank through Stripe." : "✅ You can sell tickets. Stripe still needs a detail before it pays out to your bank.";
  return p.details_submitted ? "⏳ Stripe is checking your details. Usually a few minutes." : "Finish setting up payouts with Stripe to sell paid tickets.";
}

// A ticket's meet time, in the meet's own timezone ("Sat, Dec 19, 9:00 AM").
export const ticketWhen = (iso, tz = "America/New_York") =>
  new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: tz || "America/New_York" });
