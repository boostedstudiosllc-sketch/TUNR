import { useEffect, useState } from "react";
import Sheet, { sheetTitle, muted } from "./Sheet.jsx";
import LoadError from "./LoadError.jsx";
import { loadMyTickets } from "../lib/tickets.js";
import { ticketUrl, ticketWhen } from "../lib/ticketRules.js";

const open = (link) => window.dispatchEvent(new CustomEvent("tunr:open", { detail: { link } }));

// Profile → Meets → My tickets (145): each ticket's QR for the gate.
export default function MyTickets({ onClose }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState("");
  const [shown, setShown] = useState(null);

  function load() {
    setError("");
    return loadMyTickets()
      .then(setList)
      .catch((e) => setError(e.message));
  }
  useEffect(() => {
    load();
  }, []);

  const now = Date.now();
  const ended = (t) => Date.parse(t.end_at || t.start_at) + (t.end_at ? 0 : 4 * 3600e3) < now;
  const upcoming = (list || []).filter((t) => !ended(t) && !t.void);
  const past = (list || []).filter((t) => ended(t) || t.void);
  // The soonest ticket opens with its QR, ready for the gate.
  const soonest = [...upcoming].sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at))[0]?.id;

  return (
    <Sheet onClose={onClose} label="My tickets" zIndex={310}>
      <div style={sheetTitle}>🎟️ MY TICKETS</div>
      <LoadError message={error} onRetry={load} />
      {list === null && !error && <div style={muted}>Loading…</div>}
      {list?.length === 0 && <div style={muted}>No tickets yet. Car shows that sell tickets show a 🎟️ Tickets box on the meet.</div>}
      {upcoming.map((t) => (
        <TicketCard key={t.id} t={t} big={shown === t.id || (shown === null && t.id === soonest)} onToggle={() => setShown(shown === t.id || (shown === null && t.id === soonest) ? "" : t.id)} />
      ))}
      {past.length > 0 && <div style={{ ...muted, marginTop: 14, fontWeight: 700, letterSpacing: 1 }}>PAST AND CANCELLED</div>}
      {past.map((t) => (
        <TicketCard key={t.id} t={t} big={false} />
      ))}
    </Sheet>
  );
}

function TicketCard({ t, big, onToggle }) {
  const [qr, setQr] = useState("");
  useEffect(() => {
    if (!big || t.void) return;
    import("qrcode")
      .then(({ default: QRCode }) => QRCode.toDataURL(ticketUrl(t.code), { margin: 3, width: 320, errorCorrectionLevel: "M" }))
      .then(setQr)
      .catch((e) => setQr(`error:${e.message}`));
  }, [big, t.code, t.void]);
  const state = t.void ? (t.refunded ? "Refunded" : "Cancelled") : t.checked_in_at ? `Used ${ticketWhen(t.checked_in_at, t.timezone)}` : "";
  return (
    <div style={{ marginTop: 10, border: "1px solid var(--n-2a2a2a)", borderRadius: 14, padding: "12px 14px", background: "var(--n-141414)", opacity: t.void ? 0.55 : 1 }}>
      <button onClick={onToggle} disabled={!onToggle} style={{ all: "unset", cursor: onToggle ? "pointer" : "default", display: "block", width: "100%" }}>
        <div style={{ fontSize: 17, fontWeight: 900 }}>{t.event_title}</div>
        <div style={muted}>
          {t.type} · {ticketWhen(t.start_at, t.timezone)}
          {t.cancelled && <span style={{ color: "var(--a-f87171)" }}> · meet cancelled</span>}
        </div>
        {state && <div style={{ ...muted, color: "var(--a-fbbf24)" }}>{state}</div>}
        {onToggle && !big && !t.void && <div style={{ ...muted, color: "var(--a-3cabfd)", fontWeight: 700 }}>Tap to show your QR ›</div>}
      </button>
      {big && !t.void && (
        <div style={{ textAlign: "center", marginTop: 10 }}>
          {qr.startsWith("data:") ? <img src={qr} alt={`Ticket QR code ${t.code}`} style={{ width: 240, height: 240, background: "white", padding: 8, borderRadius: 12 }} /> : qr.startsWith("error:") ? <div style={muted}>Couldn't draw the QR code ({qr.slice(6)}). Show the code instead.</div> : <div style={muted}>Drawing the QR…</div>}
          <div style={{ fontSize: 26, fontWeight: 900, letterSpacing: 4, marginTop: 6 }}>{t.code}</div>
          <div style={{ ...muted, fontSize: 12 }}>Show this at the gate. Turn your screen brightness up.</div>
          <button onClick={() => open(`meet:${t.event_id}`)} style={{ background: "none", border: "none", color: "var(--a-3cabfd)", fontWeight: 800, cursor: "pointer", marginTop: 6, fontFamily: "'Barlow Condensed', sans-serif" }}>
            See the meet →
          </button>
        </div>
      )}
    </div>
  );
}
