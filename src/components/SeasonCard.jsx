import { useEffect, useState } from "react";
import { loadSeasonBoard } from "../lib/seasons.js";
import { seasonTimeLine, prizeLine, myLine } from "../lib/seasonRules.js";
import { failWith } from "../lib/toast.js";

// Perks: this season's attendance race at a glance; tap for the board.
export default function SeasonCard({ user }) {
  const [b, setB] = useState(null);
  useEffect(() => {
    if (!user) return;
    loadSeasonBoard()
      .then(setB)
      .catch(failWith("Couldn't load the season."));
  }, [user?.id]);
  if (!user || !b?.season) return null;
  const leader = b.rows?.[0];
  return (
    <button
      onClick={() => window.dispatchEvent(new CustomEvent("tunr:open", { detail: { link: "open:seasons" } }))}
      style={{ display: "block", width: "100%", textAlign: "left", marginTop: 14, padding: "12px 14px", borderRadius: 12, background: "rgba(250,204,21,0.1)", border: "1px solid rgba(250,204,21,0.45)", color: "var(--n-f0f0f0)", cursor: "pointer" }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <span style={{ fontSize: 17, fontWeight: 900, fontFamily: "'Barlow Condensed', sans-serif", letterSpacing: 0.5 }}>🏆 {b.season.name.toUpperCase()}</span>
        <span style={{ fontSize: 12, color: "var(--n-999999)", fontFamily: "'Barlow', sans-serif" }}>{seasonTimeLine(b.season)}</span>
      </div>
      {prizeLine(b.season) && <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 4, fontFamily: "'Barlow', sans-serif" }}>🎁 {prizeLine(b.season)}</div>}
      <div style={{ fontSize: 13, color: "var(--n-cccccc)", marginTop: 2, fontFamily: "'Barlow', sans-serif" }}>
        {myLine(b.me)}
        {leader && !leader.is_me ? ` Leader: @${leader.username} (${leader.checkins}).` : ""} See the board ›
      </div>
    </button>
  );
}
