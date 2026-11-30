import { useEffect, useRef, useState } from "react";
import { keepFix, routeMetres, simplify, milesText, durationText, headingOf, resumableDrive } from "../lib/driveRules.js";
import { saveDrive } from "../lib/drives.js";
import { showError } from "../lib/toast.js";
import { errorReason } from "../lib/errors.js";
import DriveMap from "./DriveMap.jsx";

// Recording a drive (139). A web app only gets the phone's location while
// it's open on screen, so this keeps the screen awake and says so. The
// route is kept on the phone as it goes, so a reload doesn't lose it.
// Speed is never shown or kept.
const KEY = "tunr.drive.recording.v1";
const SAFETY_KEY = "tunr.drive.safety.v1";

function readSaved(userId) {
  try {
    return resumableDrive(JSON.parse(localStorage.getItem(KEY) || "null"), userId);
  } catch (e) {
    console.warn("Couldn't read the drive in progress:", e.message); // quiet: starts fresh
    return null;
  }
}
function writeSaved(d) {
  try {
    if (d) localStorage.setItem(KEY, JSON.stringify(d));
    else localStorage.removeItem(KEY);
  } catch (e) {
    console.warn("Couldn't keep the drive on this phone:", e.message); // quiet: it still records while open
  }
}

export default function DriveRecorder({ userId, cars = [], onClose, onSaved }) {
  const saved = useRef(readSaved(userId));
  const [stage, setStage] = useState(saved.current ? "resume" : "start"); // resume | start | recording | saving
  const [vehicleId, setVehicleId] = useState(saved.current?.vehicleId ?? (cars.find((c) => c.is_primary) || cars[0])?.id ?? null);
  const [points, setPoints] = useState(saved.current?.points || []); // [[lat, lng]]
  const [startedAt, setStartedAt] = useState(saved.current?.startedAt || null);
  const [now, setNow] = useState(Date.now());
  const [gps, setGps] = useState(""); // what the GPS is doing, in words
  const [error, setError] = useState("");
  const [agreed, setAgreed] = useState(() => {
    try {
      return localStorage.getItem(SAFETY_KEY) === "1";
    } catch (e) {
      console.warn(e.message); // quiet: they'll just see the safety note again
      return false;
    }
  });
  const last = useRef(null); // last kept fix
  const watch = useRef(null);
  const wake = useRef(null);
  const car = cars.find((c) => c.id === vehicleId) || null;

  useEffect(() => () => stopWatching(), []);
  useEffect(() => {
    if (stage !== "recording") return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    const back = () => document.visibilityState === "visible" && keepAwake();
    document.addEventListener("visibilitychange", back);
    return () => (clearInterval(t), document.removeEventListener("visibilitychange", back));
  }, [stage]);

  async function keepAwake() {
    try {
      wake.current = await navigator.wakeLock?.request?.("screen");
    } catch (e) {
      showError("Your screen may go to sleep, which stops the recording. Keep TUNR open.", e);
    }
  }

  function startWatching() {
    if (!("geolocation" in navigator)) {
      setError("This phone can't share its location, so drives can't be recorded.");
      return false;
    }
    setGps("Finding you…");
    watch.current = navigator.geolocation.watchPosition(
      (p) => {
        const fix = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, at: p.timestamp || Date.now() };
        if (fix.accuracy > 50) return setGps(`Weak GPS (±${Math.round(fix.accuracy)} m). Waiting for a better signal…`);
        setGps("");
        if (!keepFix(last.current, fix)) return;
        last.current = fix;
        setPoints((pts) => {
          const next = [...pts, [fix.lat, fix.lng]];
          writeSaved({ userId, startedAt: startedAtRef.current, vehicleId: vehicleRef.current, points: next });
          return next;
        });
      },
      (e) => setGps(e.code === 1 ? "Location is off for TUNR. Allow it in your phone's settings to record." : `Can't find you right now. (${errorReason(e)})`),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 }
    );
    keepAwake();
    return true;
  }
  const startedAtRef = useRef(startedAt);
  const vehicleRef = useRef(vehicleId);
  useEffect(() => {
    startedAtRef.current = startedAt;
    vehicleRef.current = vehicleId;
  }, [startedAt, vehicleId]);

  function stopWatching() {
    if (watch.current != null) navigator.geolocation.clearWatch(watch.current);
    watch.current = null;
    wake.current?.release?.().catch((e) => console.warn(e.message)); // quiet: the screen can sleep again
  }

  function start() {
    const t = Date.now();
    setStartedAt(t);
    startedAtRef.current = t;
    setPoints([]);
    last.current = null;
    if (startWatching()) setStage("recording");
  }

  function resume() {
    last.current = null;
    if (startWatching()) setStage("recording");
  }

  async function finish() {
    stopWatching();
    const route = simplify(points);
    if (route.length < 2 || routeMetres(route) < 320) {
      setError("That's under 0.2 miles, so there's nothing to save yet.");
      setStage("start");
      writeSaved(null);
      return;
    }
    setStage("saving");
    setError("");
    try {
      const r = await saveDrive({ vehicleId, startedAt, endedAt: Date.now(), route });
      writeSaved(null);
      onSaved?.(r);
    } catch (e) {
      // Kept on the phone: they can try again from here.
      setError(e.message);
      setStage("resume");
    }
  }

  function discard() {
    if (points.length > 1 && !window.confirm("Throw this drive away?")) return;
    stopWatching();
    writeSaved(null);
    onClose();
  }

  const metres = routeMetres(points);
  const elapsed = startedAt ? now - startedAt : 0;
  const btn = (bg, fg, extra) => ({ width: "100%", padding: "15px 0", borderRadius: 14, border: "none", background: bg, color: fg, fontSize: 17, fontWeight: 900, letterSpacing: 1.5, cursor: "pointer", fontFamily: "'Barlow Condensed', sans-serif", ...extra });

  return (
    <div role="dialog" aria-label="Record a drive" style={{ position: "fixed", inset: 0, zIndex: 470, background: "#0B0D10", color: "#F0F0F0", display: "flex", flexDirection: "column", padding: "calc(14px + env(safe-area-inset-top)) 16px calc(16px + env(safe-area-inset-bottom))", maxWidth: 430, margin: "0 auto" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ fontSize: 22, fontWeight: 900, fontFamily: "'Barlow Condensed', sans-serif", letterSpacing: 1 }}>{stage === "recording" ? "● RECORDING" : "RECORD A DRIVE"}</div>
        {stage !== "recording" && stage !== "saving" && (
          <button onClick={stage === "resume" ? discard : onClose} aria-label="Close" style={{ background: "#1A1D22", border: "1px solid #2A2F38", color: "#FFFFFF", width: 34, height: 34, borderRadius: "50%", cursor: "pointer" }}>
            ✕
          </button>
        )}
      </div>

      {!agreed && stage === "start" ? (
        <div style={{ marginTop: 18, fontFamily: "'Barlow', sans-serif", fontSize: 14.5, lineHeight: 1.55, color: "#C9D1DB" }}>
          <div style={{ fontSize: 40, textAlign: "center" }}>🛣️</div>
          <p style={{ marginTop: 10 }}>TUNR records your route, miles and time. Then you can see it on a map, replay it and add up your miles.</p>
          <ul style={{ paddingLeft: 18, marginTop: 8 }}>
            <li><strong>Start before you drive, and don't touch your phone while driving.</strong> Mount it, or let a passenger handle it.</li>
            <li>Keep TUNR open on screen: phones stop sharing location with web apps when they're closed.</li>
            <li>Your routes are private: only you can see them. Speed isn't recorded.</li>
            <li>Drive at legal speeds. It's a log, not a race.</li>
          </ul>
          <button
            onClick={() => {
              try {
                localStorage.setItem(SAFETY_KEY, "1");
              } catch (e) {
                console.warn(e.message); // quiet: they'll see this note again next time
              }
              setAgreed(true);
            }}
            style={btn("#0080F0", "#FFFFFF", { marginTop: 16 })}
          >
            GOT IT
          </button>
        </div>
      ) : (
        <>
          {cars.length > 0 && stage !== "recording" && stage !== "saving" && (
            <label style={{ marginTop: 14, fontSize: 12, letterSpacing: 1.4, fontWeight: 800, color: "#8A94A3" }}>
              CAR
              <select value={vehicleId || ""} onChange={(e) => setVehicleId(e.target.value || null)} style={{ display: "block", width: "100%", marginTop: 6, padding: "11px 12px", borderRadius: 10, background: "#14181F", color: "#F0F0F0", border: "1px solid #2A2F38", fontSize: 15, fontFamily: "'Barlow', sans-serif" }}>
                {cars.map((c) => (
                  <option key={c.id} value={c.id}>
                    {[c.year, c.make, c.model].filter(Boolean).join(" ") || c.nickname || "Car"}
                  </option>
                ))}
                <option value="">No car</option>
              </select>
            </label>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 14 }}>
            {[
              ["MILES", milesText(metres).replace(" mi", "")],
              ["TIME", durationText(elapsed)],
            ].map(([k, v]) => (
              <div key={k} style={{ background: "#14181F", border: "1px solid #2A2F38", borderRadius: 12, padding: "10px 12px" }}>
                <div style={{ fontSize: 11, letterSpacing: 1.5, fontWeight: 800, color: "#8A94A3" }}>{k}</div>
                <div style={{ fontSize: 34, fontWeight: 900, fontFamily: "'Barlow Condensed', sans-serif" }}>{v}</div>
              </div>
            ))}
          </div>
          <div style={{ flex: 1, marginTop: 12, minHeight: 180 }}>
            <DriveMap routes={[points]} height={260} car={last.current ? { lat: last.current.lat, lng: last.current.lng, heading: points.length > 1 ? headingOf(points[points.length - 2], points[points.length - 1]) : 0, color: car?.game_color, body: car?.game_body } : null} />
          </div>
          {gps && <div style={{ marginTop: 8, fontSize: 13, color: "#FACC15", fontFamily: "'Barlow', sans-serif" }}>{gps}</div>}
          {error && (
            <div role="alert" style={{ marginTop: 8, fontSize: 13, color: "#F87171", fontFamily: "'Barlow', sans-serif" }}>
              {error}
            </div>
          )}
          <div style={{ marginTop: 12 }}>
            {stage === "start" && (
              <button onClick={start} style={btn("#22C55E", "#0B0D10")}>
                ● START RECORDING
              </button>
            )}
            {stage === "resume" && (
              <>
                <div style={{ fontSize: 13.5, color: "#C9D1DB", fontFamily: "'Barlow', sans-serif", marginBottom: 8 }}>A drive was in progress ({milesText(metres)}). Keep going, or save it now.</div>
                <button onClick={resume} style={btn("#22C55E", "#0B0D10")}>
                  ● KEEP RECORDING
                </button>
                <button onClick={finish} style={btn("#1A1D22", "#F0F0F0", { marginTop: 8, border: "1px solid #2A2F38" })}>
                  SAVE IT NOW
                </button>
              </>
            )}
            {stage === "recording" && (
              <button onClick={finish} style={btn("#EF4444", "#FFFFFF")}>
                ■ STOP &amp; SAVE
              </button>
            )}
            {stage === "saving" && <div style={{ textAlign: "center", color: "#8A94A3", fontFamily: "'Barlow', sans-serif" }}>Saving…</div>}
            <div style={{ marginTop: 8, fontSize: 11.5, color: "#5E6773", textAlign: "center", fontFamily: "'Barlow', sans-serif" }}>Don't use your phone while driving. Keep TUNR open on screen.</div>
          </div>
        </>
      )}
    </div>
  );
}
