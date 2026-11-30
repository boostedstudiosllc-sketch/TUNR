import { useEffect, useState } from "react";
import Sheet, { sheetTitle, muted, bigButton, quietButton } from "./Sheet.jsx";
import LoadError from "./LoadError.jsx";
import ShareSheet from "./ShareSheet.jsx";
import RateMeet from "./MeetRating.jsx";
import { loadRecap } from "../lib/recaps.js";
import { makesLine, standingLine, recapDay, recapShareData, carsByModel } from "../lib/recapRules.js";

const open = (link) => window.dispatchEvent(new CustomEvent("tunr:open", { detail: { link } }));

// A meet's recap (147): how many came, what they drove, the photos, and
// where you stand this season. Opened from the morning-after alert or the meet.
export default function MeetRecap({ eventId, day = null, onClose, onToast }) {
  const [r, setR] = useState(null);
  const [error, setError] = useState("");
  const [sharing, setSharing] = useState(false);

  function load() {
    setError("");
    return loadRecap(eventId, day)
      .then(setR)
      .catch((e) => setError(e.message));
  }
  useEffect(() => {
    load();
  }, [eventId, day]);

  const ok = r?.status === "ok";
  return (
    <Sheet onClose={onClose} label="Meet recap" zIndex={310}>
      <div style={sheetTitle}>📸 RECAP</div>
      <LoadError message={error} onRetry={load} />
      {!r && !error && <div style={muted}>Loading…</div>}
      {r && !ok && <div style={muted}>{r.status === "no_recap" ? "This meet doesn't have a recap. Recaps come the morning after a meet where 3 or more people checked in." : "This meet isn't listed any more."}</div>}
      {r?.status === "no_recap" && (
        <button onClick={() => (onClose(), open(`meet:${eventId}`))} style={quietButton}>
          SEE THE MEET
        </button>
      )}
      {ok && (
        <>
          <div style={{ fontSize: 24, fontWeight: 900, lineHeight: 1.1 }}>{r.title}</div>
          <div style={muted}>
            {recapDay(r.day)}
            {r.location ? ` · ${r.location}` : ""}
          </div>
          {r.you_were_there && <div style={{ ...muted, color: "var(--a-86efac)", fontWeight: 700 }}>✓ You were there</div>}

          <div style={{ display: "flex", gap: 10, marginTop: 12 }}>
            <Stat n={r.checkins} label="cars checked in" />
            <Stat n={r.going} label="said going" />
            <Stat n={r.photos.length} label="photos" />
          </div>
          {r.makes.length > 0 && <div style={{ ...muted, marginTop: 10, color: "var(--n-cccccc)" }}>🚗 {makesLine(r.makes, 4)}</div>}
          {r.you_were_there && <RateMeet eventId={r.event_id} onToast={onToast} />}
          {r.season && <div style={{ ...box, color: "var(--a-fbbf24)", fontWeight: 700 }}>🏆 {standingLine(r.season)}</div>}

          {r.photos.length > 0 && (
            <>
              <div style={label}>PHOTOS</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
                {r.photos.map((p, i) => (
                  <img key={i} src={p.url} alt={p.caption || "Meet photo"} loading="lazy" style={{ width: "100%", aspectRatio: "1", objectFit: "cover", borderRadius: 8, background: "var(--n-1a1a1a)" }} />
                ))}
              </div>
            </>
          )}
          {r.cars.length > 0 && (
            <>
              <div style={label}>WHAT CAME</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {/* Make and model only (a car photo's link carries its owner's id, 151), same models counted together. */}
                {carsByModel(r.cars).map(([name, n]) => (
                  <div key={name} style={{ fontSize: 15, fontWeight: 800 }}>
                    🚗 {name}
                    {n > 1 && <span style={{ color: "var(--n-888888)" }}> ×{n}</span>}
                  </div>
                ))}
              </div>
            </>
          )}
          <button onClick={() => setSharing(true)} style={bigButton}>
            ↗ SHARE THE RECAP
          </button>
          <button onClick={() => (onClose(), open(`meet:${r.event_id}`))} style={quietButton}>
            SEE THE MEET
          </button>
          {sharing && <ShareSheet kind="recap" title="Share the recap" data={recapShareData(r)} onClose={() => setSharing(false)} onToast={onToast} />}
        </>
      )}
    </Sheet>
  );
}

function Stat({ n, label: text }) {
  return (
    <div style={{ flex: 1, textAlign: "center", background: "var(--n-141414)", border: "1px solid var(--n-222222)", borderRadius: 12, padding: "10px 4px" }}>
      <div style={{ fontSize: 26, fontWeight: 900 }}>{n}</div>
      <div style={{ ...muted, fontSize: 12 }}>{text}</div>
    </div>
  );
}

const box = { marginTop: 10, padding: "10px 12px", borderRadius: 10, background: "var(--n-141414)", border: "1px solid #A16207", fontSize: 14, fontFamily: "'Barlow', sans-serif" };
const label = { fontSize: 10.5, color: "var(--n-666666)", letterSpacing: 1.6, fontWeight: 700, margin: "14px 0 6px" };
const thumb = { width: 44, height: 44, borderRadius: 8, objectFit: "cover", background: "var(--n-1a1a1a)", flexShrink: 0 };
