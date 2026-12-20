import { useEffect, useState } from "react";
import { webLink } from "../lib/safeUrl.js";
import { loadFoundMeets, addFoundMeet, dismissFoundMeet, whenLabel, flagText } from "../lib/foundMeets.js";
import { muted, label, field, bigButton, quietButton } from "./Sheet.jsx";

const VIBES = ["JDM", "Euro", "Exotic", "Domestic", "Truck"];
const KIND = { meet: "🚗 Meet", show: "🏆 Car show", cruise: "🛣️ Cruise", track: "🏁 Track day", other: "📍 Event" };

// Settings → Admin → Found meets (125_found_meets.sql): meets and shows the
// daily finder found on public event sites. ADD lists one (credited to its
// source and host); DISMISS hides it. "Maybe already on TUNR" ones are shown
// last, in case the match was wrong. Each card shows the meet's flyer when
// the sweep had one, and a yellow UNVERIFIED line (173) when the sweep
// couldn't confirm it; adding one of those asks first.
export default function FoundMeetsAdmin({ onToast, onOpenLink }) {
  const [list, setList] = useState(null);
  const [vibes, setVibes] = useState({});
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState("");
  const [zoom, setZoom] = useState(null); // a flyer shown full size
  const [broken, setBroken] = useState({}); // flyers that didn't load

  const refresh = () =>
    loadFoundMeets()
      .then(setList)
      .catch((e) => (setList([]), setError(e.message)));
  useEffect(() => {
    refresh();
  }, []);

  // While a flyer is zoomed, Escape or the phone's back closes just the
  // flyer, not the whole page (Settings listens for both too). Capture-phase
  // listeners on window run before Settings' own.
  useEffect(() => {
    if (!zoom) return;
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      setZoom(null);
    };
    const onPop = (e) => {
      e.stopImmediatePropagation();
      setZoom(null);
      window.history.pushState({ tunrSettings: true }, ""); // put back the entry back just used
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("popstate", onPop, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("popstate", onPop, true);
    };
  }, [zoom]);

  const act = async (id, fn) => {
    setBusy(id);
    setError("");
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  const fresh = (list || []).filter((f) => f.status === "new");
  const maybe = (list || []).filter((f) => f.status === "duplicate");

  const card = (f) => {
    const warn = flagText(f);
    return (
    <div key={f.id} style={{ padding: "12px 0", borderBottom: "1px solid var(--n-1e1e1e)" }}>
      <div style={{ fontSize: 12, fontWeight: 800, color: "var(--n-888888)", letterSpacing: 0.6 }}>{KIND[f.kind] || KIND.other}</div>
      <div style={{ fontSize: 17, fontWeight: 900 }}>{f.title}</div>
      {warn && (
        <div role="note" style={{ margin: "6px 0", padding: "8px 10px", borderRadius: 10, background: "rgba(250, 204, 21, 0.12)", border: "1px solid rgba(250, 204, 21, 0.5)", color: "var(--a-facc15)", fontSize: 13, fontWeight: 700, lineHeight: 1.35 }}>
          ⚠️ {warn}
        </div>
      )}
      {f.flyer_url && !broken[f.id] ? (
        <button onClick={() => setZoom(f)} aria-label={`See the flyer for ${f.title}`} style={{ display: "block", padding: 0, margin: "8px 0", border: "none", background: "none", cursor: "zoom-in" }}>
          <img
            src={f.flyer_url}
            alt={`Flyer for ${f.title}`}
            loading="lazy"
            onError={() => setBroken((b) => ({ ...b, [f.id]: true }))}
            style={{ display: "block", width: 132, maxHeight: 176, objectFit: "cover", borderRadius: 10, border: "1px solid var(--n-2a2a2a)" }}
          />
        </button>
      ) : (
        <div style={{ ...muted, fontSize: 12, margin: "4px 0" }}>{f.flyer_url ? "🖼️ The flyer picture didn't load. Open the source to see it." : "🖼️ No flyer picture yet."}</div>
      )}
      <div style={{ ...muted, color: "var(--n-cccccc)" }}>
        {whenLabel(f.starts_local)}
        {f.ends_local ? ` to ${whenLabel(f.ends_local).split(" · ")[1]}` : ""}
      </div>
      <div style={muted}>
        📍 {f.location}
        {f.city && !f.location.includes(f.city.split(",")[0]) ? `, ${f.city}` : ""}
      </div>
      {(f.host || f.instagram) && (
        <div style={muted}>
          Host: {f.host || ""}
          {f.instagram ? ` @${f.instagram}` : ""}
        </div>
      )}
      {f.details && <div style={{ ...muted, fontSize: 12.5 }}>{f.details}</div>}
      {webLink(f.source_url) && (
        <a href={webLink(f.source_url)} target="_blank" rel="noreferrer noopener" style={{ ...muted, color: "var(--a-3cabfd)", fontWeight: 700, wordBreak: "break-all" }}>
          Source: {f.source_name || new URL(webLink(f.source_url)).hostname} ↗
        </a>
      )}
      {f.status === "duplicate" && f.event_id && (
        <button onClick={() => onOpenLink?.(`meet:${f.event_id}`)} style={{ display: "block", background: "none", border: "none", padding: "4px 0", color: "var(--a-facc15)", fontWeight: 800, fontSize: 13, cursor: "pointer" }}>
          Maybe already on TUNR: see that meet ›
        </button>
      )}
      <div style={{ display: "flex", gap: 6, marginTop: 8, alignItems: "center" }}>
        <select style={{ ...field, width: 100 }} value={vibes[f.id] || "JDM"} onChange={(e) => setVibes((v) => ({ ...v, [f.id]: e.target.value }))} aria-label="Vibe">
          {VIBES.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
        <button
          disabled={busy !== null}
          onClick={() =>
            (!warn || window.confirm(`“${f.title}” isn't confirmed.\n\n${warn}\n\nAdd it to TUNR anyway?`)) &&
            act(f.id, async () => {
              const r = await addFoundMeet(f, vibes[f.id] || "JDM");
              onToast?.(r.pinned ? `Added “${f.title}”` : `Added “${f.title}”. Couldn't find the spot on the map; edit the meet to pin it.`);
            })
          }
          style={{ ...bigButton, marginTop: 0, flex: 1 }}
        >
          {busy === f.id ? "ADDING…" : "ADD TO TUNR"}
        </button>
        <button disabled={busy !== null} onClick={() => act(f.id, () => dismissFoundMeet(f.id))} style={{ ...quietButton, marginTop: 0, width: 90 }}>
          DISMISS
        </button>
      </div>
    </div>
    );
  };

  return (
    <div>
      <div style={muted}>Every morning TUNR searches public event sites for Georgia car meets and shows. Check each one (open the source), then add the good ones. Nothing shows in the app until you add it.</div>
      {error && (
        <div role="alert" style={{ ...muted, color: "var(--a-f87171)", marginTop: 8 }}>
          {error}
        </div>
      )}
      {list === null && <div style={{ ...muted, marginTop: 12 }}>Loading…</div>}
      {list?.length === 0 && !error && <div style={{ ...muted, marginTop: 12 }}>Nothing waiting. New finds show up here after the morning search.</div>}
      {fresh.length > 0 && <div style={{ ...label, marginTop: 14 }}>NEW ({fresh.length})</div>}
      {fresh.map(card)}
      {maybe.length > 0 && <div style={{ ...label, marginTop: 18 }}>MAYBE ALREADY ON TUNR ({maybe.length})</div>}
      {maybe.map(card)}
      {zoom && (
        <div role="dialog" aria-label={`Flyer for ${zoom.title}`} onClick={() => setZoom(null)} style={{ position: "fixed", inset: 0, zIndex: 400, background: "rgba(0,0,0,0.92)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, cursor: "zoom-out" }}>
          <img src={zoom.flyer_url} alt={`Flyer for ${zoom.title}`} style={{ maxWidth: "100%", maxHeight: "calc(100% - 40px)", objectFit: "contain", borderRadius: 8 }} />
          <button
            onClick={() => setZoom(null)}
            aria-label="Close the flyer"
            style={{ position: "absolute", top: 12, right: 12, width: 44, height: 44, borderRadius: 22, border: "none", background: "rgba(0,0,0,0.55)", color: "white", fontSize: 22, fontWeight: 900, cursor: "pointer" }}
          >
            ✕
          </button>
          <div style={{ position: "absolute", bottom: 14, left: 0, right: 0, textAlign: "center", color: "white", opacity: 0.75, fontSize: 12 }}>Tap anywhere to close</div>
        </div>
      )}
    </div>
  );
}
