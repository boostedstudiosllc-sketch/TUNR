import { useEffect, useState } from "react";
import { loadDetailSettings, setDetailOpenDays, loadDetailBookingsAdmin, cancelDetailBooking } from "../lib/feedback.js";
import { settingsFromRow, WEEKDAY_NAMES, openDaysLabel, dayLabel, timeLabel } from "../lib/detailRules.js";
import LoadError from "./LoadError.jsx";

// Admins: Boosted Detailing's calendar. Which weekdays members can book
// (the rest show greyed out as unavailable), and every upcoming booking with
// the member's contact details. 181_detail_bookings.sql.
export default function DetailBookingsAdmin({ onToast }) {
  const [days, setDays] = useState(null);
  const [list, setList] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function load() {
    setError("");
    loadDetailSettings()
      .then((row) => setDays(settingsFromRow(row).openDays))
      .catch((e) => setError(e.message));
    loadDetailBookingsAdmin()
      .then(setList)
      .catch((e) => setError(e.message));
  }
  useEffect(load, []);

  async function toggle(d) {
    const next = days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort((a, b) => a - b);
    setSaving(true);
    try {
      await setDetailOpenDays(next);
      setDays(next);
      onToast?.(`Open: ${openDaysLabel(next)}`);
    } catch (e) {
      onToast?.(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function cancel(b) {
    if (!window.confirm(`Cancel this booking? The member gets an alert.`)) return;
    try {
      await cancelDetailBooking(b.id);
      setList((l) => l.filter((x) => x.id !== b.id));
      onToast?.("Booking cancelled. The member was told.");
    } catch (e) {
      onToast?.(e.message);
    }
  }

  if (error) return <LoadError message={error} onRetry={load} />;

  return (
    <div>
      <div style={h}>OPEN DAYS</div>
      <div style={muted}>Members can book these days. Every other day shows on the calendar as unavailable.</div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
        {WEEKDAY_NAMES.map((name, d) => {
          const on = days?.includes(d);
          return (
            <button key={name} disabled={!days || saving} aria-pressed={!!on} onClick={() => toggle(d)} style={{ ...chip, ...(on ? chipOn : {}) }}>
              {on ? "✓ " : ""}
              {name.slice(0, 3)}
            </button>
          );
        })}
      </div>

      <div style={{ ...h, marginTop: 22 }}>UPCOMING BOOKINGS</div>
      {!list ? (
        <div style={muted}>Loading…</div>
      ) : !list.length ? (
        <div style={muted}>Nothing booked yet.</div>
      ) : (
        list.map((b) => {
          const start = new Date(b.starts_at);
          return (
            <div key={b.id} style={{ padding: "12px 14px", marginTop: 8, borderRadius: 12, background: "var(--n-121212)", border: "1px solid var(--n-262626)" }}>
              <div style={{ fontSize: 17, fontWeight: 900, color: "var(--n-f0f0f0)", fontFamily: "'Barlow Condensed', sans-serif" }}>
                {dayLabel(start)} · {timeLabel(start)}–{timeLabel(new Date(b.ends_at))}
              </div>
              <div style={{ ...muted, color: "var(--n-dddddd)" }}>
                {b.service}
                {b.addons?.length ? ` + ${b.addons.join(", ")}` : ""} · {b.car}
              </div>
              <div style={muted}>
                {[b.area, b.phone, b.reply_email].filter(Boolean).join(" · ") || "No phone or email given: reply in the Inbox."}
              </div>
              {b.notes && <div style={{ ...muted, whiteSpace: "pre-wrap", marginTop: 4 }}>{b.notes}</div>}
              <button onClick={() => cancel(b)} style={{ ...chip, marginTop: 8, color: "var(--a-f87171)" }}>Cancel booking</button>
            </div>
          );
        })
      )}
    </div>
  );
}

const h = { fontSize: 12, fontWeight: 900, letterSpacing: 1.5, color: "var(--n-8a94a3)", marginBottom: 4 };
const muted = { fontSize: 13, color: "var(--n-8a94a3)", lineHeight: 1.45, fontFamily: "'Barlow', sans-serif" };
const chip = {
  padding: "8px 12px",
  minHeight: 36,
  background: "var(--n-161616)",
  border: "1px solid var(--n-2a2a2a)",
  borderRadius: 18,
  color: "var(--n-bbbbbb)",
  fontSize: 13,
  fontWeight: 800,
  cursor: "pointer",
  fontFamily: "'Barlow Condensed', sans-serif",
};
const chipOn = { border: "1px solid #0080F0", color: "var(--a-3cabfd)", background: "rgba(0, 128, 240,0.12)" };
