import { useEffect, useRef, useState } from "react";
import { INTRO_TIMING, INTRO_WAIT_MS, ZOOM, introSeen, markIntroSeen, introPlan } from "../lib/dashIntro.js";
import { savedRow, loadFlags, viewerNow } from "../lib/features.js";

// "Dashboard zoom intro" (170): each time TUNR opens, you're sitting in a car
// at night. The dash screen lights up with TUNR, then the view zooms into
// that screen and it becomes the app. Tap anywhere (or SKIP) to go straight
// in. Once per visit (not on every screen); people who ask their phone for
// less motion never see it. preview: from Settings → Admin → Features.
export default function DashIntro({ onDone, preview = false }) {
  const [phase, setPhase] = useState("idle"); // idle → lit → zoom → fade
  const done = useRef(false);

  const finish = () => {
    if (done.current) return;
    done.current = true;
    if (!preview) markIntroSeen();
    onDone?.();
  };

  useEffect(() => {
    const t = [
      setTimeout(() => setPhase("lit"), INTRO_TIMING.lightAt),
      setTimeout(() => setPhase("zoom"), INTRO_TIMING.zoomAt),
      setTimeout(() => setPhase("fade"), INTRO_TIMING.fadeAt),
      setTimeout(finish, INTRO_TIMING.doneAt),
    ];
    return () => t.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lit = phase !== "idle";
  const zoom = phase === "zoom" || phase === "fade";

  return (
    <div
      role="dialog"
      aria-label="Welcome to TUNR"
      onClick={finish}
      style={{ position: "fixed", inset: 0, zIndex: 900, background: "#050608", overflow: "hidden", cursor: "pointer", opacity: phase === "fade" ? 0 : 1, transition: "opacity 0.35s ease", fontFamily: "'Barlow Condensed', sans-serif" }}
    >
      <div
        style={{
          position: "absolute",
          inset: 0,
          transform: zoom ? `scale(${ZOOM})` : "scale(1)",
          transformOrigin: "50% 58%",
          transition: `transform ${INTRO_TIMING.zoomMs}ms cubic-bezier(0.7, 0, 0.25, 1)`,
        }}
      >
        {/* Through the windshield: a night road. */}
        <div style={{ position: "absolute", inset: "0 0 40% 0", background: "radial-gradient(120% 90% at 50% 100%, #0b2a52 0%, #06101f 55%, #050608 100%)" }} />
        <div style={{ position: "absolute", left: "50%", bottom: "40%", width: "140%", height: "34%", transform: "translateX(-50%)", background: "#14171d", clipPath: "polygon(47% 0, 53% 0, 100% 100%, 0 100%)" }} />
        <div style={{ position: "absolute", left: "50%", bottom: "40%", width: "140%", height: "34%", transform: "translateX(-50%)", background: "linear-gradient(90deg, transparent 49.6%, rgba(255,255,255,0.7) 49.6%, rgba(255,255,255,0.7) 50.4%, transparent 50.4%)", clipPath: "polygon(49.7% 0, 50.3% 0, 51% 100%, 49% 100%)", opacity: 0.6 }} />

        {/* The dashboard. */}
        <div style={{ position: "absolute", left: "-10%", right: "-10%", bottom: 0, height: "46%", background: "linear-gradient(180deg, #1a1d24 0%, #0c0e12 40%, #07080a 100%)", borderRadius: "50% 50% 0 0 / 22% 22% 0 0", boxShadow: "0 -6px 30px rgba(0,0,0,0.8)" }} />

        {/* Gauges, left of the screen. */}
        {/* Gauges either side of the screen (half the screen is min(23vw, 105px)). */}
        <Gauge left="calc(50% - min(23vw, 105px) - min(16vw, 74px) - 10px)" lit={lit} />
        <Gauge left="calc(50% + min(23vw, 105px) + 10px)" lit={lit} small />

        {/* The centre screen: where TUNR lights up, and where we zoom in. */}
        <div
          style={{
            position: "absolute",
            left: "50%",
            top: "58%",
            width: "min(46vw, 210px)",
            aspectRatio: "16 / 10",
            transform: "translate(-50%, -50%)",
            borderRadius: 10,
            border: "3px solid #2a2f38",
            background: lit ? "radial-gradient(120% 70% at 50% 0%, #0b2a52 0%, #06101f 60%, #050608 100%)" : "#030405",
            boxShadow: lit ? "0 0 28px rgba(0,128,240,0.45), inset 0 0 12px rgba(0,128,240,0.25)" : "none",
            transition: "background 0.5s ease, box-shadow 0.5s ease",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            color: "#F0F0F0",
          }}
        >
          <div style={{ opacity: lit ? 1 : 0, transition: "opacity 0.5s ease 0.15s", textAlign: "center" }}>
            <div style={{ fontSize: "clamp(22px, 8vw, 36px)", fontWeight: 900, letterSpacing: -1, lineHeight: 0.9, textShadow: "0 0 18px rgba(0,128,240,0.6)" }}>
              TUN<span style={{ color: "#0080F0" }}>R</span>
            </div>
            <div style={{ fontSize: "clamp(6px, 1.9vw, 9px)", letterSpacing: 2, color: "#7FBFF5", marginTop: 4, fontWeight: 800 }}>GEORGIA'S CAR SCENE</div>
          </div>
        </div>

        {/* Steering wheel, bottom left. */}
        <svg viewBox="0 0 200 200" aria-hidden="true" style={{ position: "absolute", left: "-14%", bottom: "-12%", width: "min(78vw, 360px)" }}>
          <circle cx="100" cy="100" r="82" fill="none" stroke="#1f232b" strokeWidth="16" />
          <circle cx="100" cy="100" r="82" fill="none" stroke="#2c313b" strokeWidth="3" />
          <path d="M28 112 Q100 128 172 112" fill="none" stroke="#1f232b" strokeWidth="18" strokeLinecap="round" />
          <circle cx="100" cy="116" r="20" fill="#16191f" stroke="#2c313b" strokeWidth="3" />
        </svg>
      </div>

      <button
        onClick={(e) => (e.stopPropagation(), finish())}
        style={{ position: "absolute", top: "calc(14px + env(safe-area-inset-top))", right: 16, background: "rgba(255,255,255,0.08)", border: "1px solid #2A3646", color: "#B9C2CF", borderRadius: 999, padding: "12px 18px", fontSize: 13, fontWeight: 800, letterSpacing: 1.2, cursor: "pointer", fontFamily: "inherit" }}
      >
        SKIP
      </button>
    </div>
  );
}

function Gauge({ left, lit, small }) {
  const size = small ? "min(12vw, 56px)" : "min(16vw, 74px)";
  return (
    <div
      aria-hidden="true"
      style={{
        position: "absolute",
        left,
        top: "60%",
        width: size,
        height: size,
        borderRadius: "50%",
        border: "2px solid #2a2f38",
        background: "#08090c",
        boxShadow: lit ? "0 0 12px rgba(0,128,240,0.35), inset 0 0 8px rgba(0,128,240,0.3)" : "none",
        transition: "box-shadow 0.5s ease",
      }}
    >
      <div style={{ position: "absolute", left: "50%", top: "50%", width: "42%", height: 2, background: lit ? "#F97316" : "#3a3f48", transformOrigin: "0 50%", transform: `rotate(${lit ? -30 : 150}deg)`, transition: "transform 0.9s cubic-bezier(0.3, 1.4, 0.5, 1), background 0.3s" }} />
    </div>
  );
}

// Whether the intro should play now: "play", "skip" or "wait".
export function introNow(row) {
  let reducedMotion = false;
  try {
    reducedMotion = Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  } catch (e) {
    // quiet: no matchMedia (very old browser); the intro is short and skippable
  }
  return introPlan({ row, seen: introSeen(), reducedMotion, viewer: viewerNow() });
}

// Over the whole app (main.jsx), whatever screen opens first: signed in or
// out, the welcome screen or a link to a meet. On a phone's first visit the
// switches aren't known yet: a dark cover holds for a moment while they
// load, so the intro never plays when it's switched off.
export function IntroGate() {
  const [intro, setIntro] = useState(() => introNow(savedRow("dash_intro"))); // "play" | "skip" | "wait"
  useEffect(() => {
    if (intro !== "wait") return undefined;
    let alive = true;
    const give = setTimeout(() => alive && setIntro("skip"), INTRO_WAIT_MS);
    loadFlags()
      .then(() => alive && setIntro(introNow(savedRow("dash_intro")) === "play" ? "play" : "skip"))
      .catch((e) => (console.warn(e.message), alive && setIntro("skip"))); // quiet: no intro is fine; the app still opens
    return () => {
      alive = false;
      clearTimeout(give);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (intro === "wait") return <div aria-hidden="true" style={{ position: "fixed", inset: 0, zIndex: 900, background: "#050608" }} />;
  if (intro === "play") return <DashIntro onDone={() => setIntro("skip")} />;
  return null;
}
