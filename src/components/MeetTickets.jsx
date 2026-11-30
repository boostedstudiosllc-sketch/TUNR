import { useEffect, useState } from "react";
import { loadEventTickets, buyTickets } from "../lib/tickets.js";
import { priceLine, leftLine, orderCost, exactMoney, ticketError } from "../lib/ticketRules.js";
import LoadError from "./LoadError.jsx";
import HostTickets from "./HostTickets.jsx";

const open = (link) => window.dispatchEvent(new CustomEvent("tunr:open", { detail: { link } }));

// On a meet: its tickets (145). Buyers pick how many and pay (Stripe
// Checkout) or claim free ones; hosts get SELL TICKETS / MANAGE TICKETS.
export default function MeetTickets({ event, user, onNeedAccount, onToast }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [qty, setQty] = useState({});
  const [busy, setBusy] = useState("");
  const [managing, setManaging] = useState(false);

  function load() {
    setError("");
    return loadEventTickets(event.id)
      .then(setData)
      .catch((e) => setError(e.message));
  }
  useEffect(() => {
    load();
  }, [event.id, user?.id]);

  if (error) return <LoadError message={error} onRetry={load} />;
  if (!data) return null;
  const types = data.types || [];
  // Nothing to show: no tickets, and not a host who could add some.
  if (!types.length && !(data.host && data.can_sell)) return null;

  async function buy(t) {
    if (!user) return onNeedAccount();
    setBusy(t.id);
    try {
      const r = await buyTickets(t.id, qty[t.id] || 1);
      if (r?.free) {
        onToast("🎟️ You're in! Your ticket is in Profile → Meets → My tickets.");
        await load();
      }
    } catch (e) {
      onToast(e.message);
    } finally {
      setBusy("");
    }
  }

  return (
    <div style={card}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
        <div style={{ fontSize: 17, fontWeight: 900, letterSpacing: 0.6 }}>🎟️ TICKETS</div>
        {data.mine > 0 && (
          <button onClick={() => open("open:tickets")} style={linkButton}>
            You have {data.mine} →
          </button>
        )}
      </div>
      {!types.length && <div style={muted}>Selling entry for this show? Add show-car and spectator tickets.</div>}
      {types.map((t) => {
        const n = qty[t.id] || 1;
        const cost = orderCost(t, n);
        const left = leftLine(t);
        return (
          <div key={t.id} style={{ borderTop: "1px solid var(--n-222222)", paddingTop: 10, marginTop: 10, opacity: t.active ? 1 : 0.5 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 16, fontWeight: 900 }}>
                  {t.name} {!t.active && <span style={{ ...muted, fontSize: 12 }}>(hidden)</span>}
                </div>
                {t.description && <div style={muted}>{t.description}</div>}
                <div style={{ ...muted, color: "var(--n-cccccc)" }}>
                  {priceLine(t)}
                  {left && t.on_sale && <span style={{ color: t.left === 0 ? "var(--a-f87171)" : "var(--a-fbbf24)", fontWeight: 700 }}> · {left}</span>}
                </div>
              </div>
              {t.on_sale && (
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                  <button aria-label="One fewer" disabled={n <= 1} onClick={() => setQty((q) => ({ ...q, [t.id]: n - 1 }))} style={stepper}>
                    −
                  </button>
                  <span style={{ minWidth: 16, textAlign: "center", fontWeight: 900 }}>{n}</span>
                  <button aria-label="One more" disabled={n >= Math.min(data.max_per_order || 10, t.left ?? 99)} onClick={() => setQty((q) => ({ ...q, [t.id]: n + 1 }))} style={stepper}>
                    +
                  </button>
                </div>
              )}
            </div>
            {t.on_sale ? (
              <button disabled={busy === t.id} onClick={() => buy(t)} style={buyButton}>
                {busy === t.id ? "ONE MOMENT…" : t.price_cents > 0 ? `BUY ${n > 1 ? `${n} ` : ""}· ${exactMoney(cost.total)}` : n > 1 ? `GET ${n} FREE TICKETS` : "GET A FREE TICKET"}
              </button>
            ) : (
              <div style={{ ...muted, marginTop: 6 }}>{t.left === 0 ? "Sold out." : data.open ? (t.price_cents > 0 && data.host && !data.payout_ready ? ticketError("payouts_needed") : "Not on sale right now.") : "Ticket sales are closed."}</div>
            )}
          </div>
        );
      })}
      {types.some((t) => t.price_cents > 0) && (
        <div style={{ ...muted, fontSize: 11.5, marginTop: 8 }}>
          Paid by card through Stripe. The ticket money goes to the host; the fee is TUNR's. Tickets aren't refundable unless the host refunds you or the meet is cancelled (then everything comes back, fee included).
        </div>
      )}
      {data.host && data.can_sell && (
        <button onClick={() => setManaging(true)} style={hostButton}>
          {types.length ? "🎟️ MANAGE TICKETS, SALES & GATE" : "🎟️ SELL TICKETS"}
        </button>
      )}
      {managing && (
        <HostTickets
          event={event}
          onClose={() => {
            setManaging(false);
            load();
          }}
          onToast={onToast}
        />
      )}
    </div>
  );
}

const card = { marginTop: 14, padding: "14px 16px", background: "var(--n-141414)", border: "1px solid var(--n-2a2a2a)", borderRadius: 12, fontFamily: "'Barlow Condensed', sans-serif" };
const muted = { fontSize: 13, color: "var(--n-888888)", fontFamily: "'Barlow', sans-serif", lineHeight: 1.5 };
const linkButton = { background: "none", border: "none", color: "var(--a-3cabfd)", fontWeight: 800, fontSize: 13, cursor: "pointer", padding: 0, fontFamily: "'Barlow Condensed', sans-serif" };
const stepper = { width: 32, height: 32, borderRadius: 16, border: "1px solid var(--n-2a2a2a)", background: "var(--n-1a1a1a)", color: "var(--n-f0f0f0)", fontSize: 18, fontWeight: 900, cursor: "pointer" };
const buyButton = { width: "100%", marginTop: 8, padding: "11px 0", borderRadius: 10, border: "none", background: "#0080F0", color: "#fff", fontSize: 14, fontWeight: 900, letterSpacing: 1.2, cursor: "pointer", fontFamily: "'Barlow Condensed', sans-serif" };
const hostButton = { width: "100%", marginTop: 12, padding: "11px 0", borderRadius: 10, border: "1px solid #0080F0", background: "rgba(0, 128, 240,0.12)", color: "var(--a-3cabfd)", fontSize: 13, fontWeight: 900, letterSpacing: 1.2, cursor: "pointer", fontFamily: "'Barlow Condensed', sans-serif" };
