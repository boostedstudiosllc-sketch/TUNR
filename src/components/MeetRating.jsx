import { useEffect, useState } from "react";
import { loadMyRating, rateMeet, loadHostRep } from "../lib/meetRatings.js";
import { REASONS, repLine, repTone } from "../lib/meetRatingRules.js";

// "How was it?" 👍 / 👎 for members who checked in (150). Shows nothing to
// anyone who can't rate. dayHint: the recap knows they were there.
export default function RateMeet({ eventId, onToast }) {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [askWhy, setAskWhy] = useState(false);

  useEffect(() => {
    loadMyRating(eventId)
      .then(setState)
      .catch((e) => onToast?.(e.message));
  }, [eventId]);
  if (!state?.can_rate) return null;

  async function rate(score, reason = null) {
    setBusy(true);
    try {
      await rateMeet(eventId, score, reason);
      setState((s) => ({ ...s, score, reason }));
      setAskWhy(score < 0 && !reason);
      if (score > 0 || reason) onToast?.("Thanks! Ratings help members find good meets.");
    } catch (e) {
      onToast?.(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={box}>
      <div style={{ fontSize: 15, fontWeight: 900 }}>How was it?</div>
      <div style={{ fontSize: 12.5, color: "var(--n-888888)", fontFamily: "'Barlow', sans-serif" }}>Only people who checked in can rate. The host sees the overall score, not who rated.</div>
      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
        <button aria-pressed={state.score === 1} disabled={busy} onClick={() => rate(1)} style={thumb(state.score === 1, "#22C55E")}>
          👍 Good meet
        </button>
        <button aria-pressed={state.score === -1} disabled={busy} onClick={() => (setAskWhy(true), rate(-1, state.reason))} style={thumb(state.score === -1, "#EF4444")}>
          👎 Not great
        </button>
      </div>
      {(askWhy || state.score === -1) && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
          {REASONS.map(([id, text]) => (
            <button key={id} aria-pressed={state.reason === id} disabled={busy} onClick={() => rate(-1, id)} style={chip(state.reason === id)}>
              {text}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// The host's rating, on the meet and their profile.
export function HostRep({ host, eventId = null, style = {} }) {
  const [rep, setRep] = useState(null);
  useEffect(() => {
    let alive = true;
    loadHostRep(host, eventId)
      .then((r) => alive && setRep(r))
      .catch(() => {}); // quiet: the rating is extra; the meet shows without it
    return () => {
      alive = false;
    };
  }, [host, eventId]);
  if (!rep?.shown) return null; // under 5 ratings: no score to show yet
  const tone = repTone(rep);
  const color = tone === "good" ? "var(--a-86efac)" : tone === "bad" ? "var(--a-f87171)" : tone === "ok" ? "var(--a-fbbf24)" : "var(--n-888888)";
  return (
    <span style={{ fontSize: 12.5, fontWeight: 700, color, fontFamily: "'Barlow', sans-serif", ...style }}>
      {repLine(rep)}
      {rep.shown && rep.shut_down >= 3 ? ` · shut down ${rep.shut_down}×` : ""}
    </span>
  );
}

const box = { marginTop: 12, padding: "12px 14px", background: "var(--n-141414)", border: "1px solid var(--n-2a2a2a)", borderRadius: 12, fontFamily: "'Barlow Condensed', sans-serif" };
const thumb = (on, color) => ({ flex: 1, padding: "10px 0", borderRadius: 10, border: `1px solid ${on ? color : "var(--n-2a2a2a)"}`, background: on ? `${color}22` : "var(--n-1a1a1a)", color: "var(--n-f0f0f0)", fontSize: 14, fontWeight: 900, cursor: "pointer", fontFamily: "'Barlow Condensed', sans-serif" });
const chip = (on) => ({ padding: "6px 10px", borderRadius: 16, fontSize: 12, fontWeight: 700, cursor: "pointer", background: on ? "rgba(239,68,68,0.15)" : "var(--n-161616)", color: on ? "var(--a-f87171)" : "var(--n-888888)", border: `1px solid ${on ? "#EF4444" : "var(--n-2a2a2a)"}`, fontFamily: "'Barlow Condensed', sans-serif" });
