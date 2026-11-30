import { useEffect, useState } from "react";
import { loadHelpRatings } from "../lib/helpChat.js";
import { muted, label, Chip } from "./Sheet.jsx";
import LoadError from "./LoadError.jsx";

// Settings → Admin → Help answers: 👍/👎 per topic, weakest first, so you
// know which part of the help guide (src/data/helpGuide.js) to improve.
// Only topics and counts exist; nobody's questions are stored.
const NAMES = { meets: "Meets & the map", hosting: "Posting & hosting meets", linkups: "Linkups & convoys", parts: "Parts marketplace", garage: "Garage & VINs", drives: "Drives", points: "Points & rewards", streak: "Pit Stop streaks", membership: "TUNR+", shop: "Merch shop", alerts: "Alerts", account: "Account & privacy", games: "Arcade", community: "Forums, clubs & spots", other: "Other" };

export default function HelpRatingsAdmin() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const load = () => {
    setError("");
    return loadHelpRatings(days)
      .then(setData)
      .catch((e) => setError(e.message));
  };
  useEffect(() => {
    load();
  }, [days]);
  const topics = data?.topics || [];
  return (
    <div>
      <div style={muted}>How members rate TUNR Help's answers, by topic. Topics with the most 👎 are first: improve that part of the help guide. Only topics and counts are kept, never what anyone typed.</div>
      <div style={{ display: "flex", gap: 6, marginTop: 12 }}>
        {[7, 30, 90].map((d) => (
          <Chip key={d} active={days === d} onClick={() => setDays(d)}>
            {d} DAYS
          </Chip>
        ))}
      </div>
      <LoadError message={error} onRetry={load} />
      {data && <div style={{ ...muted, marginTop: 10 }}>{Number(data.questions).toLocaleString("en-US")} questions asked in that time.</div>}
      {data && topics.length === 0 && <div style={{ ...muted, marginTop: 8 }}>No ratings yet.</div>}
      <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 10 }}>
        {topics.map((t) => {
          const total = Number(t.up) + Number(t.down);
          const pct = total ? Math.round((Number(t.up) / total) * 100) : 0;
          return (
            <div key={t.topic} style={{ background: "var(--n-141414)", border: "1px solid var(--n-222222)", borderRadius: 10, padding: "9px 12px", fontFamily: "'Barlow', sans-serif" }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}>
                <strong>{NAMES[t.topic] || t.topic}</strong>
                <span>
                  👍 {t.up} · 👎 {t.down}
                </span>
              </div>
              <div style={{ height: 6, borderRadius: 3, background: "rgba(239,68,68,0.35)", marginTop: 6, overflow: "hidden" }}>
                <div style={{ width: `${pct}%`, height: "100%", background: "#22C55E" }} />
              </div>
              <div style={{ ...label, marginTop: 4, marginBottom: 0 }}>{pct}% HELPFUL</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
