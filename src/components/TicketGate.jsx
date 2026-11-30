import { useEffect, useRef, useState } from "react";
import { scanTicket } from "../lib/tickets.js";
import { codeFrom, gateResult } from "../lib/ticketRules.js";

// The gate (145): scan a ticket's QR with the camera (phones whose browser
// can read QR codes), or type the code. Each ticket gets in once. Always dark.
export default function TicketGate({ eventId = null, eventTitle = "", initialCode = "", onClose }) {
  const [typed, setTyped] = useState("");
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [camera, setCamera] = useState("off"); // off | on | unsupported | blocked
  const video = useRef(null);
  const stream = useRef(null);
  const last = useRef({ code: "", at: 0 });

  async function check(code) {
    if (!code) return setResult({ tone: "bad", title: "❓ THAT'S NOT A TICKET CODE", line: "Codes are 10 letters and numbers, like K7Q2M9XR4P.", count: "" });
    // The camera sees the same QR many times a second: once per 4 seconds.
    if (last.current.code === code && Date.now() - last.current.at < 4000) return;
    last.current = { code, at: Date.now() };
    setBusy(true);
    try {
      const r = await scanTicket(code, eventId);
      setResult(gateResult(r));
      navigator.vibrate?.(r?.status === "ok" ? 80 : [60, 60, 60]);
    } catch (e) {
      setResult({ tone: "bad", title: "Couldn't check that ticket", line: e.message, count: "" });
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (initialCode) check(codeFrom(initialCode));
  }, [initialCode]);

  const stop = () => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  };
  useEffect(() => stop, []);

  async function startCamera() {
    if (!("BarcodeDetector" in window) || !navigator.mediaDevices?.getUserMedia) return setCamera("unsupported");
    try {
      const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      video.current.srcObject = stream.current;
      await video.current.play();
      setCamera("on");
      const tick = async () => {
        if (!stream.current) return;
        try {
          const found = await detector.detect(video.current);
          if (found[0]?.rawValue) await check(codeFrom(found[0].rawValue));
        } catch (e) {
          // quiet: a frame the detector couldn't read; the next one is tried
        }
        setTimeout(tick, 350);
      };
      tick();
    } catch (e) {
      stop();
      setCamera(e?.name === "NotAllowedError" ? "blocked" : "unsupported");
    }
  }

  const tone = result?.tone === "good" ? { bg: "#052E16", border: "#22C55E", color: "#4ADE80" } : { bg: "#3F0B0B", border: "#EF4444", color: "#F87171" };
  return (
    <div role="dialog" aria-label="Ticket gate" style={wrap}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <div style={{ fontSize: 22, fontWeight: 900, letterSpacing: 1 }}>🎟️ THE GATE</div>
          {eventTitle && <div style={{ fontSize: 13, color: "#9CA3AF", fontFamily: "'Barlow', sans-serif" }}>{eventTitle}</div>}
        </div>
        <button onClick={() => (stop(), onClose())} aria-label="Close" style={closeBtn}>
          ✕
        </button>
      </div>

      <video ref={video} muted playsInline style={{ width: "100%", borderRadius: 14, marginTop: 12, background: "#000", display: camera === "on" ? "block" : "none", maxHeight: 300, objectFit: "cover" }} />
      {camera !== "on" && (
        <button onClick={startCamera} style={{ ...bigBtn, background: "#0080F0" }}>
          📷 SCAN WITH THE CAMERA
        </button>
      )}
      {camera === "unsupported" && <div style={note}>This browser can't read QR codes in TUNR. Point your phone's Camera app at the ticket instead (it opens TUNR and checks it), or type the code below.</div>}
      {camera === "blocked" && <div style={note}>The camera is blocked for TUNR. Allow it in your browser's site settings, or type the code below.</div>}

      {result && (
        <div aria-live="assertive" style={{ marginTop: 14, padding: "18px 16px", borderRadius: 14, background: tone.bg, border: `2px solid ${tone.border}`, textAlign: "center" }}>
          <div style={{ fontSize: 30, fontWeight: 900, color: tone.color, letterSpacing: 1 }}>{result.title}</div>
          <div style={{ fontSize: 15, color: "#E5E7EB", marginTop: 4, fontFamily: "'Barlow', sans-serif" }}>{result.line}</div>
          {result.count && <div style={{ fontSize: 13, color: "#9CA3AF", marginTop: 4 }}>{result.count}</div>}
        </div>
      )}

      <div style={{ fontSize: 11, letterSpacing: 1.6, color: "#9CA3AF", fontWeight: 700, marginTop: 18 }}>OR TYPE THE CODE</div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          check(codeFrom(typed));
          setTyped("");
        }}
        style={{ display: "flex", gap: 8, marginTop: 6 }}
      >
        <input value={typed} onChange={(e) => setTyped(e.target.value.toUpperCase())} maxLength={14} autoCapitalize="characters" autoComplete="off" placeholder="K7Q2M9XR4P" style={input} />
        <button disabled={busy} style={{ ...bigBtn, width: "auto", marginTop: 0, padding: "0 18px", background: "#16A34A" }}>
          CHECK
        </button>
      </form>
    </div>
  );
}

const wrap = { position: "fixed", inset: 0, zIndex: 400, background: "#05070C", color: "#F9FAFB", padding: "20px 20px calc(24px + env(safe-area-inset-bottom))", overflowY: "auto", fontFamily: "'Barlow Condensed', sans-serif", maxWidth: 430, margin: "0 auto" };
const closeBtn = { background: "#1F2937", border: "1px solid #374151", color: "#fff", borderRadius: "50%", width: 36, height: 36, fontSize: 16, cursor: "pointer" };
const bigBtn = { width: "100%", marginTop: 14, padding: "14px 0", borderRadius: 12, border: "none", color: "#fff", fontSize: 16, fontWeight: 900, letterSpacing: 1.2, cursor: "pointer", fontFamily: "'Barlow Condensed', sans-serif" };
const note = { marginTop: 10, fontSize: 13, color: "#D1D5DB", fontFamily: "'Barlow', sans-serif", lineHeight: 1.5 };
const input = { flex: 1, minWidth: 0, padding: "12px 14px", borderRadius: 10, border: "1px solid #374151", background: "#111827", color: "#fff", fontSize: 20, fontWeight: 800, letterSpacing: 3, fontFamily: "'Barlow Condensed', sans-serif" };
