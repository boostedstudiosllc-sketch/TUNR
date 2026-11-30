import { useEffect, useState } from "react";
import { loadLotAlerts, sendLotAlert } from "../lib/meetRatings.js";
import { LOT_KINDS, lotAlertText } from "../lib/meetRatingRules.js";
import { wazeUrl } from "../lib/geo.js";
import { failWith } from "../lib/toast.js";

// On a meet (150): the host's latest updates ("police here", "we're moving")
// for everyone, and for hosts, one-tap alerts to everyone checked in or going.
// part: "banner" (the latest update, near the top of the meet), "panel" (the
// host's buttons) or both.
export default function LotAlerts({ event, isHost, live, onToast, part = "both" }) {
  const [alerts, setAlerts] = useState([]);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState("");
  const [message, setMessage] = useState("");
  const [place, setPlace] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = () =>
    loadLotAlerts(event.id)
      .then(setAlerts)
      .catch(failWith("Couldn't load the host's updates."));
  useEffect(() => {
    refresh();
    window.addEventListener("tunr:lot-alert", refresh);
    const t = live ? setInterval(refresh, 60000) : null;
    return () => {
      window.removeEventListener("tunr:lot-alert", refresh);
      if (t) clearInterval(t);
    };
  }, [event.id, live]);

  async function send() {
    if (kind === "police" && !window.confirm("Send 🚨 POLICE ARE HERE to everyone checked in or going?")) return;
    setBusy(true);
    try {
      const r = await sendLotAlert(event.id, kind, { message: message.trim() || null, place: place.trim() || null });
      onToast(`Sent to ${r.sent} ${r.sent === 1 ? "person" : "people"}`);
      setOpen(false);
      setKind("");
      setMessage("");
      setPlace("");
      await refresh();
      window.dispatchEvent(new CustomEvent("tunr:lot-alert"));
    } catch (e) {
      onToast(e.message);
    } finally {
      setBusy(false);
    }
  }

  const latest = alerts[0];
  return (
    <>
      {part !== "panel" &&
        latest &&
        (() => {
          const t = lotAlertText(latest);
          const nav = latest.kind === "move" ? wazeUrl({ place: latest.place, lat: latest.lat, lng: latest.lng }) : null;
          return (
            <div role="status" style={{ marginTop: 12, padding: "12px 14px", borderRadius: 12, border: `2px solid ${t.urgent ? "#EF4444" : "#A16207"}`, background: t.urgent ? "rgba(239,68,68,0.10)" : "rgba(250,204,21,0.08)" }}>
              <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1.4, color: "var(--n-888888)" }}>HOST UPDATE · {new Date(latest.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</div>
              <div style={{ fontSize: 18, fontWeight: 900, color: t.urgent ? "var(--a-f87171)" : "var(--a-fbbf24)" }}>
                {t.icon} {t.title}
              </div>
              {t.body && <div style={{ fontSize: 13.5, color: "var(--n-cccccc)", fontFamily: "'Barlow', sans-serif" }}>{t.body}</div>}
              {nav && (
                <a href={nav} target="_blank" rel="noopener noreferrer" style={{ display: "inline-block", marginTop: 6, color: "var(--a-3cabfd)", fontWeight: 800, fontSize: 13 }}>
                  🚙 Directions to the new spot
                </a>
              )}
              {isHost && latest.recipients != null && <div style={{ fontSize: 12, color: "var(--n-888888)", marginTop: 4 }}>Sent to {latest.recipients}</div>}
            </div>
          );
        })()}
      {part !== "banner" && isHost && live && (
        <div style={{ marginTop: 10 }}>
          {!open ? (
            <button onClick={() => setOpen(true)} style={{ width: "100%", padding: "11px 0", borderRadius: 10, border: "1px solid #EF4444", background: "rgba(239,68,68,0.10)", color: "var(--a-f87171)", fontSize: 13, fontWeight: 900, letterSpacing: 1.4, cursor: "pointer", fontFamily: "'Barlow Condensed', sans-serif" }}>
              🚨 LOT ALERT (TELL EVERYONE AT THE MEET)
            </button>
          ) : (
            <div style={{ padding: "12px 14px", borderRadius: 12, background: "var(--n-141414)", border: "1px solid var(--n-2a2a2a)" }}>
              <div style={{ fontSize: 12.5, color: "var(--n-888888)", fontFamily: "'Barlow', sans-serif", marginBottom: 6 }}>Goes straight to everyone checked in or going.</div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                {LOT_KINDS.map(([id, icon, text]) => (
                  <button key={id} aria-pressed={kind === id} onClick={() => setKind(id)} style={{ padding: "10px 6px", borderRadius: 10, border: `1px solid ${kind === id ? "#EF4444" : "var(--n-2a2a2a)"}`, background: kind === id ? "rgba(239,68,68,0.12)" : "var(--n-1a1a1a)", color: "var(--n-f0f0f0)", fontWeight: 900, fontSize: 13.5, cursor: "pointer", fontFamily: "'Barlow Condensed', sans-serif" }}>
                    {icon} {text}
                  </button>
                ))}
              </div>
              {kind && <div style={{ fontSize: 12, color: "var(--n-888888)", marginTop: 6, fontFamily: "'Barlow', sans-serif" }}>{LOT_KINDS.find((k) => k[0] === kind)[3]}</div>}
              {kind === "move" && <input value={place} maxLength={120} onChange={(e) => setPlace(e.target.value)} placeholder="New spot, e.g. Kroger lot, 123 Main St" style={input} />}
              {kind && <input value={message} maxLength={140} onChange={(e) => setMessage(e.target.value)} placeholder={kind === "custom" ? "Your message" : "Add a note (optional)"} style={input} />}
              <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                <button disabled={!kind || busy} onClick={send} style={{ flex: 1, padding: "11px 0", borderRadius: 10, border: "none", background: "#EF4444", color: "#fff", fontWeight: 900, letterSpacing: 1.2, cursor: "pointer", fontFamily: "'Barlow Condensed', sans-serif" }}>
                  {busy ? "SENDING…" : "SEND"}
                </button>
                <button onClick={() => setOpen(false)} style={{ flex: 1, padding: "11px 0", borderRadius: 10, border: "1px solid var(--n-2a2a2a)", background: "var(--n-1a1a1a)", color: "var(--n-cccccc)", fontWeight: 900, cursor: "pointer", fontFamily: "'Barlow Condensed', sans-serif" }}>
                  CANCEL
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}

const input = { width: "100%", boxSizing: "border-box", marginTop: 8, padding: "10px 12px", borderRadius: 10, border: "1px solid var(--n-2a2a2a)", background: "var(--n-0f0f0f)", color: "var(--n-f0f0f0)", fontSize: 15, fontFamily: "'Barlow', sans-serif" };
