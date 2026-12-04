import { useEffect, useRef, useState } from "react";
import Sheet, { sheetTitle, muted, bigButton, quietButton } from "./Sheet.jsx";
import { photoPart, identifyCar } from "../lib/carSpotter.js";
import { viewAsk, yearsText, carName, sureText, garagePrefill, MAX_PHOTOS, GARAGE_PREFILL } from "../lib/carSpotterRules.js";

const open = (link) => window.dispatchEvent(new CustomEvent("tunr:open", { detail: { link } }));

// "What car is that?" (157): photograph a car, TUNR says what it is, and
// asks for one more angle (front, back, a badge…) when it isn't sure. Up to
// 3 photos of the same car are checked together. Photos aren't saved.
export default function CarSpotter({ user, onClose, onNeedAccount, onToast }) {
  const [photos, setPhotos] = useState([]); // [{ mime, data, preview }]
  const [car, setCar] = useState(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const input = useRef(null);
  const pick = useRef(null);

  useEffect(() => () => photos.forEach((p) => URL.revokeObjectURL(p.preview)), []);

  async function add(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!user) return onNeedAccount();
    setBusy(true);
    setProblem("");
    try {
      const part = await photoPart(file);
      const next = [...photos, part].slice(-MAX_PHOTOS);
      setPhotos(next);
      setCar(await identifyCar(next));
    } catch (err) {
      setProblem(err.message);
    } finally {
      setBusy(false);
    }
  }
  function startOver() {
    photos.forEach((p) => URL.revokeObjectURL(p.preview));
    setPhotos([]);
    setCar(null);
    setProblem("");
  }
  function addToGarage() {
    try {
      sessionStorage.setItem(GARAGE_PREFILL, JSON.stringify(garagePrefill(car)));
      localStorage.setItem("tunr.profile.tab", "garage");
    } catch (e) {
      onToast(`Couldn't pass the car to your garage. (${e.message}) Add it there by hand.`);
    }
    onClose();
    open("tab:profile");
    setTimeout(() => window.dispatchEvent(new CustomEvent("tunr:garage-add")), 300);
  }

  const ask = car && viewAsk(car);
  const full = photos.length >= MAX_PHOTOS;
  const takeLabel = photos.length === 0 ? "📷 TAKE A PHOTO" : ask ? `📷 TAKE ONE OF ${ask.title.replace(/^Take one of /, "").toUpperCase()}` : "📷 ADD ANOTHER ANGLE";
  return (
    <Sheet onClose={onClose} label="What car is that?" zIndex={320}>
      <div style={sheetTitle}>📷 WHAT CAR IS THAT?</div>
      <div style={{ ...muted, marginTop: -6 }}>Snap a car at a meet or on the street. If TUNR isn't sure, it tells you which side to shoot next.</div>
      <input ref={input} type="file" accept="image/*" capture="environment" onChange={add} style={{ display: "none" }} />
      <input ref={pick} type="file" accept="image/*" onChange={add} style={{ display: "none" }} />

      {photos.length > 0 && (
        <div style={{ display: "flex", gap: 6, marginTop: 12 }}>
          {photos.map((p, i) => (
            <img key={p.preview} src={p.preview} alt={`Photo ${i + 1}`} style={{ width: 84, height: 84, objectFit: "cover", borderRadius: 10, background: "var(--n-1a1a1a)" }} />
          ))}
        </div>
      )}

      {busy && <div style={{ ...muted, marginTop: 12, fontWeight: 700 }}>🔍 Looking at the car…</div>}
      {problem && <div role="alert" style={{ color: "var(--a-f87171)", fontSize: 13.5, marginTop: 10, fontFamily: "'Barlow', sans-serif" }}>{problem}</div>}

      {car && !busy && (
        <div style={result}>
          {car.is_car ? (
            <>
              <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1.4, color: car.confidence >= 85 ? "var(--a-86efac)" : "var(--a-fbbf24)" }}>
                {sureText(car.confidence).toUpperCase()} · {car.confidence}%
              </div>
              <div style={{ fontSize: 24, fontWeight: 900, lineHeight: 1.1 }}>{carName(car)}</div>
              <div style={{ ...muted, color: "var(--n-cccccc)" }}>{[car.generation || yearsText(car), car.trim, car.body].filter(Boolean).join(" · ")}</div>
              {car.clues && <div style={{ ...muted, marginTop: 6 }}>🔎 {car.clues}</div>}
              {car.modified && <div style={{ ...muted }}>🔧 Modified: {car.modified}</div>}
              {car.alternatives.length > 0 && (
                <div style={{ ...muted, marginTop: 6 }}>
                  Could also be: {car.alternatives.map((a) => `${a.make} ${a.model}${a.years ? ` (${a.years})` : ""}`).join(", ")}
                </div>
              )}
            </>
          ) : (
            <div style={{ fontSize: 16, fontWeight: 800 }}>Couldn't tell what car that is.</div>
          )}
          {ask && !full && (
            <div style={askBox}>
              <div style={{ fontSize: 15, fontWeight: 900, color: "var(--a-3cabfd)" }}>📸 {ask.title}</div>
              <div style={{ ...muted, color: "var(--n-cccccc)" }}>{ask.how}</div>
              {ask.why && <div style={{ ...muted, fontSize: 12.5 }}>{ask.why}</div>}
            </div>
          )}
          {ask && full && <div style={{ ...muted, marginTop: 8 }}>That's as sure as 3 photos get. START OVER to try different angles.</div>}
        </div>
      )}

      {!full && (
        <button disabled={busy} onClick={() => (user ? input.current?.click() : onNeedAccount())} style={bigButton}>
          {busy ? "CHECKING…" : takeLabel}
        </button>
      )}
      {!full && !busy && (
        <button onClick={() => (user ? pick.current?.click() : onNeedAccount())} style={{ ...quietButton, marginTop: 6 }}>
          CHOOSE FROM PHOTOS
        </button>
      )}
      {car?.is_car && (
        <>
          <button onClick={addToGarage} style={quietButton}>
            🚗 IT'S MINE: ADD TO MY GARAGE
          </button>
          <button onClick={() => (onClose(), open("open:shops"))} style={quietButton}>
            🏪 SHOPS FOR THIS CAR
          </button>
        </>
      )}
      {photos.length > 0 && !busy && (
        <button onClick={startOver} style={{ ...quietButton, color: "var(--n-888888)" }}>
          START OVER
        </button>
      )}
      <div style={{ ...muted, fontSize: 11.5, marginTop: 10 }}>
        Photos go to Google's Gemini to be checked. TUNR doesn't save them; Google may keep them under its own terms. Try not to include people or number plates. It can be wrong, especially with look-alikes and modified cars. Don't use it while driving.
      </div>
    </Sheet>
  );
}

const result = { marginTop: 12, padding: "14px 16px", background: "var(--n-141414)", border: "1px solid var(--n-2a2a2a)", borderRadius: 14 };
const askBox = { marginTop: 12, padding: "10px 12px", borderRadius: 10, border: "1px dashed #0080F0", background: "rgba(0, 128, 240,0.08)" };
