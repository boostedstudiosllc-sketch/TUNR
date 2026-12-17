import { useEffect, useRef, useState } from "react";
import { photoPart, identifyCar } from "../lib/carSpotter.js";
import { viewAsk, yearsText, carName, sureText, garagePrefill, MAX_PHOTOS, GARAGE_PREFILL } from "../lib/carSpotterRules.js";
import { blurPlates, platesFor, tapBox, boxAt } from "../lib/plateBlur.js";
import { loadVehicles, uploadVehiclePhoto } from "../lib/store.js";
import { addCarPhotos, loadCarPhotos } from "../lib/carPhotos.js";
import { errorReason } from "../lib/errors.js";

const open = (link) => window.dispatchEvent(new CustomEvent("tunr:open", { detail: { link } }));

// Car scanner (157): point the camera at a car and tap SCAN; TUNR says what
// it is, and when it isn't sure, which angle to scan next (up to 3 frames
// of the same car are checked together). Scans aren't saved. A member can
// choose to save one frame to their garage: plates are blurred on the phone
// first (the AI says where they are; tap to blur any it missed), and only
// that blurred copy is uploaded. Full screen and always dark, like a camera.
export default function CarSpotter({ user, onClose, onNeedAccount, onToast }) {
  const [photos, setPhotos] = useState([]); // [{ mime, data, preview }]
  const [car, setCar] = useState(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [camera, setCamera] = useState({ state: "starting", why: "" }); // starting | live | off
  const [saving, setSaving] = useState(false);
  const video = useRef(null);
  const stream = useRef(null);
  const pick = useRef(null);
  const photosRef = useRef(photos);
  photosRef.current = photos;

  useEffect(() => {
    startCamera();
    return () => {
      stopCamera();
      photosRef.current.forEach((p) => URL.revokeObjectURL(p.preview));
    };
  }, []);

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) return setCamera({ state: "off", why: "This browser can't use the camera here. Pick a photo instead." });
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      stream.current = s;
      if (video.current) {
        video.current.srcObject = s;
        await video.current.play().catch(() => {}); // quiet: autoplay is allowed for muted inline video; the frame still shows
      }
      setCamera({ state: "live", why: "" });
    } catch (e) {
      const why =
        e?.name === "NotSupportedError"
          ? "This browser can't use the camera here. Pick a photo instead."
          : e?.name === "NotAllowedError" || e?.name === "SecurityError"
          ? "Camera is blocked for TUNR. Allow it in your browser's site settings, or pick a photo."
          : e?.name === "NotFoundError" || e?.name === "OverconstrainedError"
            ? "No camera found on this device. Pick a photo instead."
            : e?.name === "NotReadableError"
              ? "Another app is using the camera. Close it and try again, or pick a photo."
              : `Couldn't start the camera. (${errorReason(e)}) Pick a photo instead.`;
      setCamera({ state: "off", why });
    }
  }
  function stopCamera() {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  }

  // The current camera frame as a JPEG file (the phone never keeps it).
  async function grabFrame() {
    const v = video.current;
    if (!v?.videoWidth) throw new Error("The camera isn't ready yet. Try again in a second.");
    const k = Math.min(1, 1600 / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(v.videoWidth * k);
    c.height = Math.round(v.videoHeight * k);
    c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
    const blob = await new Promise((done) => c.toBlob(done, "image/jpeg", 0.88));
    if (!blob) throw new Error("Couldn't grab the camera frame. Try again.");
    return new File([blob], "scan.jpg", { type: "image/jpeg" });
  }

  async function scan(file) {
    if (!user) return onNeedAccount();
    if (busy) return;
    setBusy(true);
    setProblem("");
    let part = null;
    try {
      part = await photoPart(file || (await grabFrame()));
      const next = [...photos, part].slice(-MAX_PHOTOS);
      const found = await identifyCar(next);
      // A frame with no car in it isn't kept: the next scan starts clean.
      if (!found.is_car) throw new Error("Couldn't tell what car that is. Get the whole car in the frame and scan again.");
      if (photos.length >= MAX_PHOTOS) URL.revokeObjectURL(photos[0].preview);
      setPhotos(next);
      setCar(found);
      part = null;
    } catch (err) {
      if (part) URL.revokeObjectURL(part.preview);
      setProblem(err.message);
    } finally {
      setBusy(false);
    }
  }
  function picked(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) scan(file);
  }
  function startOver() {
    photos.forEach((p) => URL.revokeObjectURL(p.preview));
    setPhotos([]);
    setCar(null);
    setProblem("");
    setSaving(false);
  }
  function toGarage(photoUrl = "") {
    try {
      sessionStorage.setItem(GARAGE_PREFILL, JSON.stringify(garagePrefill(car, photoUrl, user?.id)));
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
  const scanLabel = busy ? "CHECKING…" : !car ? "Point at a car and tap SCAN" : ask && !full ? `SCAN ${ask.title.replace(/^Take one of /, "").toUpperCase()}` : full ? "NEW CAR" : "SCAN ANOTHER ANGLE";
  const onShutter = () => (full ? startOver() : camera.state === "live" ? scan() : user ? pick.current?.click() : onNeedAccount());

  return (
    <div role="dialog" aria-label="Car scanner" style={screen}>
      <video ref={video} playsInline muted autoPlay style={{ ...fill, objectFit: "cover", opacity: camera.state === "live" ? 1 : 0 }} />
      {camera.state !== "live" && photos.length > 0 && <img src={photos[photos.length - 1].preview} alt="" style={{ ...fill, objectFit: "cover", opacity: 0.5 }} />}
      <Finder busy={busy} />

      <div style={topBar}>
        <button onClick={onClose} aria-label="Close the scanner" style={roundBtn}>✕</button>
        <div style={{ fontWeight: 900, letterSpacing: 1.6, fontSize: 13, textShadow: "0 1px 4px #000" }}>SCAN A CAR</div>
        <button onClick={() => (user ? pick.current?.click() : onNeedAccount())} aria-label="Pick a photo instead" style={roundBtn}>🖼️</button>
      </div>
      {camera.state === "starting" && <div style={centerNote}>Starting the camera…</div>}
      {camera.state === "off" && !car && !busy && !problem && (
        <div style={centerNote}>
          {camera.why}
          <button onClick={() => (user ? pick.current?.click() : onNeedAccount())} style={{ ...pill, marginTop: 12 }}>
            PICK A PHOTO
          </button>
        </div>
      )}
      <input ref={pick} type="file" accept="image/*" onChange={picked} style={{ display: "none" }} />

      <div style={bottom}>
        {problem && (
          <div role="alert" style={{ ...card, color: "#fca5a5", fontSize: 13.5, fontWeight: 700 }}>
            {problem}
          </div>
        )}
        {car && !busy && <Result car={car} ask={ask} full={full} />}
        {car?.is_car && !busy && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "center", marginTop: 8 }}>
            <button onClick={() => setSaving(true)} style={pill}>💾 SAVE PHOTO TO GARAGE</button>
            <button onClick={() => (onClose(), open("open:shops"))} style={pill}>🏪 SHOPS</button>
          </div>
        )}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 18, marginTop: 12 }}>
          <div style={{ width: 64, display: "flex", gap: 3, justifyContent: "flex-end" }}>
            {photos.map((p, i) => (
              <img key={p.preview} src={p.preview} alt={`Scan ${i + 1}`} style={{ width: 20, height: 28, objectFit: "cover", borderRadius: 4, border: "1px solid rgba(255,255,255,0.5)" }} />
            ))}
          </div>
          <button onClick={onShutter} disabled={busy || camera.state === "starting"} aria-label={scanLabel} style={{ ...shutter(busy), opacity: camera.state === "starting" ? 0.5 : 1 }}>
            <span style={{ fontSize: busy ? 11 : 13, fontWeight: 900, letterSpacing: 1 }}>{busy ? "…" : full ? "NEW" : "SCAN"}</span>
          </button>
          <div style={{ width: 64 }}>
            {photos.length > 0 && !busy && (
              <button onClick={startOver} style={{ ...linkBtn }}>
                RESET
              </button>
            )}
          </div>
        </div>
        <div style={{ textAlign: "center", fontSize: 11.5, fontWeight: 800, letterSpacing: 1, marginTop: 6, color: "#e5e5e5" }}>{scanLabel}</div>
        <div style={{ textAlign: "center", fontSize: 10.5, color: "#a3a3a3", marginTop: 6, lineHeight: 1.35, fontFamily: "'Barlow', sans-serif" }}>
          Scans aren't saved. Frames go to Google's Gemini to be checked (Google may keep them under its terms). Can be wrong with look-alikes and modified cars. Don't scan while driving.
        </div>
      </div>

      {saving && <SavePhoto user={user} car={car} photos={photos} onToast={onToast} onCancel={() => setSaving(false)} onNewCar={toGarage} onSaved={onClose} />}
    </div>
  );
}

function Finder({ busy }) {
  const c = (pos) => ({ position: "absolute", width: 34, height: 34, borderColor: busy ? "#3cabfd" : "rgba(255,255,255,0.85)", borderStyle: "solid", borderWidth: 0, ...pos });
  return (
    <div aria-hidden style={{ position: "absolute", left: "8%", right: "8%", top: "14%", height: "30%", pointerEvents: "none" }}>
      <div style={c({ left: 0, top: 0, borderLeftWidth: 3, borderTopWidth: 3, borderTopLeftRadius: 10 })} />
      <div style={c({ right: 0, top: 0, borderRightWidth: 3, borderTopWidth: 3, borderTopRightRadius: 10 })} />
      <div style={c({ left: 0, bottom: 0, borderLeftWidth: 3, borderBottomWidth: 3, borderBottomLeftRadius: 10 })} />
      <div style={c({ right: 0, bottom: 0, borderRightWidth: 3, borderBottomWidth: 3, borderBottomRightRadius: 10 })} />
      {busy && <div style={{ position: "absolute", left: 6, right: 6, height: 2, background: "#3cabfd", boxShadow: "0 0 12px #3cabfd", animation: "tunrScanLine 1.1s ease-in-out infinite alternate" }} />}
      <style>{"@keyframes tunrScanLine{from{top:6%}to{top:94%}}"}</style>
    </div>
  );
}

function Result({ car, ask, full }) {
  if (!car.is_car) return <div style={{ ...card, fontWeight: 800 }}>Couldn't tell what car that is. Get the whole car in the frame and scan again.</div>;
  return (
    <div style={card}>
      <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1.4, color: car.confidence >= 85 ? "#86efac" : "#fbbf24" }}>
        {sureText(car.confidence).toUpperCase()} · {car.confidence}%
      </div>
      <div style={{ fontSize: 23, fontWeight: 900, lineHeight: 1.1 }}>{carName(car)}</div>
      <div style={{ ...small, color: "#d4d4d4" }}>{[car.generation || yearsText(car), car.trim, car.body].filter(Boolean).join(" · ")}</div>
      {car.clues && <div style={small}>🔎 {car.clues}</div>}
      {car.modified && <div style={small}>🔧 Modified: {car.modified}</div>}
      {car.alternatives.length > 0 && <div style={small}>Could also be: {car.alternatives.map((a) => `${a.make} ${a.model}${a.years ? ` (${a.years})` : ""}`).join(", ")}</div>}
      {ask && !full && (
        <div style={{ marginTop: 8, padding: "8px 10px", borderRadius: 10, border: "1px dashed #3cabfd", background: "rgba(60,171,253,0.1)" }}>
          <div style={{ fontSize: 14, fontWeight: 900, color: "#3cabfd" }}>📸 {ask.title.replace(/^Take one of/, "Scan")}</div>
          <div style={{ ...small, color: "#d4d4d4" }}>{ask.how}</div>
          {ask.why && <div style={small}>{ask.why}</div>}
        </div>
      )}
      {ask && full && <div style={small}>That's as sure as 3 scans get. Tap NEW to start over with different angles.</div>}
    </div>
  );
}

// Save one scan to the garage, plates blurred first. The member sees the
// blurred photo exactly as it will be saved, and can tap to blur more.
function SavePhoto({ user, car, photos, onToast, onCancel, onNewCar, onSaved }) {
  const [idx, setIdx] = useState(photos.length - 1);
  const [boxes, setBoxes] = useState(() => platesFor(car?.plates, photos.length));
  const [preview, setPreview] = useState({ url: "", file: null });
  const [cars, setCars] = useState(null);
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  const [size, setSize] = useState(1);
  const img = useRef(null);
  const found = platesFor(car?.plates, idx + 1).length;

  const [loadFail, setLoadFail] = useState("");
  const loadCars = () => {
    setCars(null);
    setLoadFail("");
    loadVehicles(user.id)
      .then(setCars)
      .catch((e) => (setCars([]), setLoadFail(e.message)));
  };
  useEffect(loadCars, [user.id]);
  useEffect(() => setBoxes(platesFor(car?.plates, idx + 1)), [idx]);
  useEffect(() => {
    let live = true;
    let url = "";
    setPreview((p) => ({ ...p, file: null })); // nothing saves until this blur is drawn
    blurPlates(photos[idx].preview, boxes)
      .then((file) => {
        url = URL.createObjectURL(file);
        if (live) setPreview({ url, file });
        else URL.revokeObjectURL(url);
      })
      .catch((e) => live && setProblem(e.message));
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [idx, boxes]);

  function tap(e) {
    const r = img.current?.getBoundingClientRect();
    if (!r?.width) return;
    const fx = (e.clientX - r.left) / r.width;
    const fy = (e.clientY - r.top) / r.height;
    const hit = boxAt(boxes, fx, fy);
    setBoxes(hit >= 0 ? boxes.filter((_, i) => i !== hit) : [...boxes, tapBox(fx, fy, r.width, r.height, size)]);
  }
  async function saveTo(v) {
    if (!preview.file || busy) return;
    setBusy(v ? v.id : "new");
    setProblem("");
    try {
      if (!v) {
        const url = await uploadVehiclePhoto(preview.file, user.id);
        return onNewCar(url);
      }
      const have = (await loadCarPhotos(v.id)).length;
      await addCarPhotos(v, [preview.file], user.id, have);
      onToast(`Saved to your ${[v.year, v.make, v.model].filter(Boolean).join(" ")}. Plates blurred.`);
      onSaved();
    } catch (e) {
      setProblem(e.message);
      setBusy("");
    }
  }

  return (
    <div style={{ ...screen, zIndex: 2, background: "#000", overflowY: "auto", padding: "max(14px, env(safe-area-inset-top)) 16px 24px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <button onClick={onCancel} aria-label="Back to the scanner" style={roundBtn}>←</button>
        <div style={{ fontWeight: 900, letterSpacing: 1.4, fontSize: 13 }}>SAVE TO GARAGE</div>
        <div style={{ width: 44 }} />
      </div>
      {photos.length > 1 && (
        <div style={{ display: "flex", gap: 6, justifyContent: "center", marginTop: 12 }}>
          {photos.map((p, i) => (
            <button key={p.preview} onClick={() => setIdx(i)} aria-label={`Use scan ${i + 1}`} style={{ padding: 0, border: i === idx ? "2px solid #3cabfd" : "2px solid transparent", borderRadius: 8, background: "none" }}>
              <img src={p.preview} alt="" style={{ width: 52, height: 52, objectFit: "cover", borderRadius: 6, display: "block" }} />
            </button>
          ))}
        </div>
      )}
      <div style={{ position: "relative", marginTop: 12 }}>
        {preview.url ? (
          <img ref={img} src={preview.url} onClick={tap} alt="The photo that will be saved, plates blurred" style={{ maxWidth: "100%", maxHeight: "45vh", width: "auto", height: "auto", display: "block", margin: "0 auto", borderRadius: 12, cursor: "crosshair" }} />
        ) : (
          <div style={{ ...small, padding: 40, textAlign: "center" }}>Blurring plates…</div>
        )}
      </div>
      <div style={{ ...small, color: "#d4d4d4", marginTop: 8 }}>
        {found ? `🔒 Blurred ${found} plate${found === 1 ? "" : "s"} TUNR found.` : "🔒 TUNR didn't spot a plate."} Tap any plate you can still read to blur it; tap a blur to undo.
      </div>
      <div style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 6 }}>
        <span style={small}>Tap blur size:</span>
        {[
          ["S", 0.6],
          ["M", 1],
          ["L", 1.6],
        ].map(([l, k]) => (
          <button key={l} onClick={() => setSize(k)} style={{ ...chip, background: size === k ? "#3cabfd" : "rgba(255,255,255,0.12)", color: size === k ? "#000" : "#fff" }}>
            {l}
          </button>
        ))}
      </div>
      {problem && (
        <div role="alert" style={{ color: "#fca5a5", fontSize: 13.5, fontWeight: 700, marginTop: 10 }}>
          {problem}
        </div>
      )}
      <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1.4, color: "#a3a3a3", marginTop: 16 }}>WHICH CAR?</div>
      {cars === null && <div style={small}>Loading your garage…</div>}
      {loadFail && (
        <div role="alert" style={{ ...small, color: "#fca5a5", fontWeight: 700 }}>
          {loadFail}{" "}
          <button onClick={loadCars} style={{ ...linkBtn, color: "#3cabfd" }}>
            TRY AGAIN
          </button>
        </div>
      )}
      {(cars || []).map((v) => (
        <button key={v.id} disabled={!!busy || !preview.file} onClick={() => saveTo(v)} style={rowBtn}>
          🚗 {[v.year, v.make, v.model].filter(Boolean).join(" ") || "Your car"}
          <span style={{ float: "right", color: "#3cabfd" }}>{busy === v.id ? "SAVING…" : "ADD"}</span>
        </button>
      ))}
      <button disabled={!!busy || !preview.file} onClick={() => saveTo(null)} style={rowBtn}>
        ➕ A new car: {carName(car)}
        <span style={{ float: "right", color: "#3cabfd" }}>{busy === "new" ? "SAVING…" : "ADD"}</span>
      </button>
      <div style={{ ...small, fontSize: 11, marginTop: 12 }}>Only this blurred copy is uploaded. Garage photos are public on your profile.</div>
    </div>
  );
}

const screen = { position: "fixed", inset: 0, zIndex: 320, background: "#000", color: "#fff", overflow: "hidden", fontFamily: "'Barlow Condensed', 'Barlow', sans-serif" };
const fill = { position: "absolute", inset: 0, width: "100%", height: "100%" };
const topBar = { position: "absolute", top: 0, left: 0, right: 0, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "max(12px, env(safe-area-inset-top)) 14px 12px", background: "linear-gradient(rgba(0,0,0,0.6), transparent)" };
const roundBtn = { width: 44, height: 44, borderRadius: 22, border: "none", background: "rgba(0,0,0,0.55)", color: "#fff", fontSize: 17, cursor: "pointer" };
const centerNote = { position: "absolute", left: 24, right: 24, top: "36%", textAlign: "center", fontSize: 15, fontWeight: 700, display: "flex", flexDirection: "column", alignItems: "center", textShadow: "0 1px 4px #000" };
const bottom = { position: "absolute", left: 0, right: 0, bottom: 0, padding: "40px 14px max(14px, env(safe-area-inset-bottom))", background: "linear-gradient(transparent, rgba(0,0,0,0.85) 30%)", maxHeight: "72%", overflowY: "auto" };
const card = { padding: "12px 14px", background: "rgba(16,16,16,0.88)", border: "1px solid rgba(255,255,255,0.14)", borderRadius: 14, backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)", marginTop: 8 };
const small = { fontSize: 13, color: "#a3a3a3", marginTop: 4, fontFamily: "'Barlow', sans-serif", lineHeight: 1.35 };
const pill = { padding: "12px 16px", borderRadius: 999, border: "1px solid rgba(255,255,255,0.25)", background: "rgba(0,0,0,0.6)", color: "#fff", fontWeight: 800, fontSize: 12.5, letterSpacing: 0.8, cursor: "pointer", fontFamily: "inherit" };
const linkBtn = { padding: "12px 6px", background: "none", border: "none", color: "#d4d4d4", fontWeight: 800, fontSize: 12, letterSpacing: 1, cursor: "pointer", fontFamily: "inherit" };
const chip = { border: "none", borderRadius: 8, padding: "10px 14px", minWidth: 44, fontWeight: 800, fontSize: 12, cursor: "pointer", fontFamily: "inherit" };
const rowBtn = { display: "block", width: "100%", textAlign: "left", marginTop: 8, padding: "12px 14px", borderRadius: 12, border: "1px solid rgba(255,255,255,0.14)", background: "rgba(255,255,255,0.06)", color: "#fff", fontWeight: 800, fontSize: 14, cursor: "pointer", fontFamily: "inherit" };
const shutter = (busy) => ({ width: 74, height: 74, borderRadius: 37, border: "4px solid #fff", background: busy ? "#3cabfd" : "rgba(255,255,255,0.18)", color: "#fff", cursor: busy ? "wait" : "pointer", boxShadow: "0 0 0 3px rgba(0,0,0,0.35)", fontFamily: "inherit" });
