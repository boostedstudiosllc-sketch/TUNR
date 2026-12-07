import { useEffect, useRef, useState } from "react";
import { loadToday, sendAnswer, parkDrive, practiceQuestion, checkPractice, revealPractice } from "../lib/lastLight.js";
import { TIERS, MAX_ANSWERS, MAX_MISSES, POINTS, pointsFor, stopFor, nextStop, photoUrl, answerLine } from "../lib/lastLightRules.js";

// Last Light (arcade): one car question a day, the same for everyone. Type
// answers; the rarer the answer, the further you drive into the sunset (the
// photos go from golden hour to the last purple light). 5 answers or 3
// misses and you're parked. Today's drive pays up to 3 points; practice is
// free. Photos: Boosted Photography.

const REDUCED = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const PHOTOS = ["start", "01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11"];

// The photo behind everything, fading to the next stop as the miles climb.
function Scenery({ photo }) {
  const [layers, setLayers] = useState([{ photo, id: 0 }]);
  useEffect(() => {
    setLayers((l) => (l[l.length - 1].photo === photo ? l : [...l.slice(-1), { photo, id: l[l.length - 1].id + 1 }]));
  }, [photo]);
  useEffect(() => {
    // The next photos load ahead so a fade never waits on the network.
    const i = PHOTOS.indexOf(photo);
    for (const p of PHOTOS.slice(i + 1, i + 3)) new Image().src = photoUrl(p);
  }, [photo]);
  return (
    <div aria-hidden="true" style={{ position: "absolute", inset: 0, overflow: "hidden", background: "linear-gradient(180deg, #1a0f2a 0%, #08060E 70%)" }}>
      {/* The top of the screen, so the car sits above the question panel. */}
      <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: "64%" }}>
        {layers.map((l, i) => (
          <img
            key={l.id}
            src={photoUrl(l.photo)}
            alt=""
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", objectPosition: "center 78%", animation: i > 0 && !REDUCED ? "fadeIn 1.2s ease" : undefined }}
          />
        ))}
        <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(8,6,14,0.7) 0%, rgba(8,6,14,0) 20%, rgba(8,6,14,0) 72%, #08060E 100%)" }} />
      </div>
    </div>
  );
}

// The miles, counting up to where you are.
function useOdometer(target) {
  const [shown, setShown] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    if (REDUCED) return setShown(target);
    const start = performance.now();
    const a = from.current;
    let raf;
    const step = (t) => {
      const k = Math.min(1, (t - start) / 1100);
      const v = a + (target - a) * (1 - Math.pow(1 - k, 3));
      setShown(v);
      from.current = v;
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return shown;
}

export default function LastLight({ user, onClose, onNeedAccount }) {
  const [mode, setMode] = useState("home"); // home | daily | practice
  const [daily, setDaily] = useState(null); // { day, question, run, end }
  const [prac, setPrac] = useState(null); // { question, answers, misses, miles, done, end, seen }
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState(null); // { text, color }
  const [error, setError] = useState("");
  const input = useRef(null);

  useEffect(() => {
    if (!user) return;
    loadToday()
      .then(setDaily)
      .catch((e) => setError(e.message));
  }, [user]);

  const game = mode === "daily" ? (daily ? { ...(daily.run || {}), question: daily.question, end: daily.end, answers: daily.run?.answers || [] } : null) : mode === "practice" ? prac : null;
  const miles = game?.miles || 0;
  const done = !!game?.done;
  const odometer = useOdometer(mode === "home" ? 0 : miles);
  const stop = stopFor(miles);
  const next = nextStop(miles);

  async function startPractice() {
    setError("");
    setFlash(null);
    setBusy(true);
    try {
      const seen = prac?.seen || [];
      const { question } = await practiceQuestion(seen);
      setPrac({ question, answers: [], misses: 0, miles: 0, done: false, end: null, seen: [...seen, question.id].slice(-12) });
      setMode("practice");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  function startDaily() {
    if (!user) return onNeedAccount?.();
    setError("");
    setFlash(null);
    setMode("daily");
  }

  function say(matched, status, misses) {
    if (status === "repeat") return setFlash({ text: `You already said ${matched?.name || "that"}.`, color: "#CBD5E1" });
    if (!matched) return setFlash({ text: `Not on the list. Miss ${misses} of ${MAX_MISSES}.`, color: "#F87171" });
    const t = TIERS[matched.tier];
    setFlash({ text: `${matched.name}: ${t.label}! +${matched.miles} mi`, color: t.color });
  }

  async function submit(e) {
    e.preventDefault();
    const answer = text.trim();
    if (!answer || busy || done) return;
    setBusy(true);
    setError("");
    try {
      if (mode === "daily") {
        const r = await sendAnswer(answer);
        setDaily((d) => ({ ...d, run: r.run, end: r.end }));
        say(r.matched, r.status, r.run?.misses);
      } else {
        const { matched } = await checkPractice(prac.question.id, answer);
        const repeat = matched && prac.answers.some((a) => a.key === matched.key);
        const answers = matched && !repeat ? [...prac.answers, matched] : prac.answers;
        const misses = prac.misses + (matched ? 0 : 1);
        const p = { ...prac, answers, misses, miles: answers.reduce((s, a) => s + a.miles, 0) };
        say(matched, repeat ? "repeat" : "ok", misses);
        if (answers.length >= MAX_ANSWERS || misses >= MAX_MISSES) await finishPractice(p);
        else setPrac(p);
      }
      setText("");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  }

  async function finishPractice(p) {
    const { missed } = await revealPractice(p.question.id, p.answers.map((a) => a.key));
    setPrac({ ...p, done: true, end: { missed } });
  }

  async function park() {
    if (busy || done) return;
    setBusy(true);
    setError("");
    try {
      if (mode === "daily") {
        const r = await parkDrive();
        setDaily((d) => ({ ...d, run: r.run, end: r.end }));
      } else await finishPractice(prac);
      setFlash(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const photo = mode === "home" ? "start" : stop.photo;
  return (
    <div role="dialog" aria-label="Last Light" style={{ position: "fixed", inset: 0, zIndex: 410, background: "#08060E", color: "#F5F3FF", fontFamily: "'Barlow Condensed', sans-serif", display: "flex", flexDirection: "column" }}>
      <Scenery photo={photo} />

      <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 6, padding: "calc(8px + env(safe-area-inset-top)) 12px 8px", maxWidth: 560, width: "100%", margin: "0 auto", boxSizing: "border-box" }}>
        <div style={{ flex: 1, fontSize: "clamp(20px, 6vw, 26px)", fontWeight: 900, letterSpacing: 1.5, textShadow: "0 2px 12px rgba(0,0,0,0.6)" }}>
          LAST <span style={{ color: "#FB923C" }}>LIGHT</span>
        </div>
        <button
          onClick={mode === "home" ? onClose : () => (setMode("home"), setFlash(null))}
          aria-label={mode === "home" ? "Close the game" : "Back"}
          style={{ width: 44, height: 44, borderRadius: 12, border: "1px solid rgba(255,255,255,0.18)", background: "rgba(8,6,14,0.55)", color: "#fff", fontSize: 18, cursor: "pointer" }}
        >
          {mode === "home" ? "✕" : "←"}
        </button>
      </div>

      {mode !== "home" && game && (
        <div style={{ position: "relative", textAlign: "center", marginTop: 4, textShadow: "0 2px 14px rgba(0,0,0,0.8)" }} aria-live="polite">
          <div style={{ display: "inline-block", padding: "6px 16px", borderRadius: 12, background: "rgba(8,6,14,0.55)", border: "1px solid rgba(255,255,255,0.15)" }}>
            <div style={{ fontFamily: "'Space Mono', monospace", fontSize: 34, fontWeight: 700, letterSpacing: 2 }}>
              {Math.round(odometer).toString().padStart(3, "0")}
              <span style={{ fontSize: 15, marginLeft: 6, color: "#FDBA74" }}>MI</span>
            </div>
            <div style={{ fontSize: 13, fontWeight: 800, letterSpacing: 1.5, color: "#FDE68A" }}>{stop.name.toUpperCase()}</div>
          </div>
          {!done && next && <div style={{ fontSize: 12.5, fontWeight: 700, marginTop: 6, color: "#E9D5FF" }}>Next stop: {next.name} at {next.at} mi</div>}
        </div>
      )}

      <div style={{ flex: 1 }} />

      <div style={{ position: "relative", maxWidth: 560, width: "100%", margin: "0 auto", padding: "0 14px calc(16px + env(safe-area-inset-bottom))", boxSizing: "border-box", maxHeight: "68vh", overflowY: "auto" }}>
        {error && (
          <div role="alert" style={{ ...panel, color: "#FCA5A5", fontFamily: "'Barlow', sans-serif", fontSize: 14, marginBottom: 8 }}>
            {error}
          </div>
        )}

        {mode === "home" && <Home user={user} daily={daily} busy={busy} onDaily={startDaily} onPractice={startPractice} />}

        {mode !== "home" && !game && <div style={{ ...panel, fontSize: 16, fontWeight: 800 }}>Loading today's question…</div>}

        {game && mode !== "home" && (
          <div style={panel}>
            <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: 2, color: "#FDBA74" }}>{mode === "daily" ? "TODAY'S QUESTION" : "PRACTICE · NO POINTS"}</div>
            <div style={{ fontSize: 26, fontWeight: 900, lineHeight: 1.05, marginTop: 2 }}>{game.question.q}</div>
            <div style={{ ...small, marginTop: 4 }}>
              {game.question.hint} {game.question.count} answers count; rare ones go further.
            </div>

            {game.answers.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
                {game.answers.map((a) => (
                  <span key={a.key} style={{ padding: "5px 10px", borderRadius: 999, background: "rgba(255,255,255,0.08)", border: `1px solid ${TIERS[a.tier]?.color}`, fontSize: 14, fontWeight: 800 }}>
                    {a.name} <span style={{ color: TIERS[a.tier]?.color, fontSize: 12 }}>+{a.miles}</span>
                    {done && game.end?.said?.[a.key] != null && <span style={{ color: "#C4B5FD", fontSize: 12 }}> · {game.end.said[a.key]}%</span>}
                  </span>
                ))}
              </div>
            )}

            {!done && (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10, fontSize: 13, fontWeight: 800, color: "#CBD5E1" }}>
                  <span>
                    ANSWERS {game.answers.length}/{MAX_ANSWERS}
                  </span>
                  <span aria-label={`${game.misses || 0} of ${MAX_MISSES} misses`}>
                    {Array.from({ length: MAX_MISSES }, (_, i) => (
                      <span key={i} style={{ color: i < (game.misses || 0) ? "#F87171" : "rgba(255,255,255,0.25)", marginRight: 3 }}>
                        ✕
                      </span>
                    ))}
                  </span>
                </div>
                <form onSubmit={submit} style={{ display: "flex", gap: 8, marginTop: 10 }}>
                  <input
                    ref={input}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    maxLength={60}
                    autoFocus
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="words"
                    spellCheck={false}
                    enterKeyHint="go"
                    aria-label="Your answer"
                    placeholder="Type an answer…"
                    style={{ flex: 1, minWidth: 0, padding: "13px 14px", borderRadius: 12, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(255,255,255,0.08)", color: "#fff", fontSize: 17, fontFamily: "'Barlow', sans-serif", outline: "none" }}
                  />
                  <button type="submit" disabled={busy || !text.trim()} style={{ ...go, opacity: busy || !text.trim() ? 0.55 : 1 }}>
                    {busy ? "…" : "DRIVE"}
                  </button>
                </form>
                {flash && (
                  <div role="status" style={{ marginTop: 8, fontSize: 16, fontWeight: 900, color: flash.color }}>
                    {flash.text}
                  </div>
                )}
                {game.answers.length > 0 && (
                  <button onClick={park} disabled={busy} style={{ ...quiet, marginTop: 10 }}>
                    🅿️ PARK IT {mode === "daily" && pointsFor(miles) > 0 ? `· +${pointsFor(miles)} POINTS` : ""}
                  </button>
                )}
              </>
            )}

            {done && <End mode={mode} game={game} stop={stop} onPractice={startPractice} onHome={() => setMode("home")} busy={busy} />}
          </div>
        )}
        <div style={{ ...small, textAlign: "center", marginTop: 8, opacity: 0.75 }}>📸 Photos: Boosted Photography</div>
      </div>
    </div>
  );
}

function Home({ user, daily, busy, onDaily, onPractice }) {
  const run = daily?.run;
  return (
    <div style={panel}>
      <div style={{ fontSize: 28, fontWeight: 900, lineHeight: 1 }}>Drive into the sunset.</div>
      <div style={{ ...small, fontSize: 14.5, marginTop: 6, color: "#E9D5FF" }}>
        One car question a day. Type answers: everyday ones move you a few miles, rare ones send you deep into the night.
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 4, marginTop: 12 }}>
        {Object.values(TIERS).map((t) => (
          <div key={t.label} style={{ textAlign: "center", padding: "6px 2px", borderRadius: 8, background: "rgba(255,255,255,0.06)" }}>
            <div style={{ fontSize: 11, fontWeight: 800, color: t.color }}>{t.label.toUpperCase()}</div>
            <div style={{ fontSize: 15, fontWeight: 900 }}>+{t.miles}</div>
          </div>
        ))}
      </div>
      <div style={{ ...small, marginTop: 10 }}>
        Up to {MAX_ANSWERS} answers; {MAX_MISSES} misses and you're parked. Today's drive pays{" "}
        {[...POINTS].reverse().map(([at, p], i) => `${i ? ", " : ""}+${p} at ${at} mi`).join("")}, once a day.
      </div>
      {run?.done ? (
        <button onClick={onDaily} style={{ ...go, width: "100%", marginTop: 12 }}>
          TODAY: {run.miles} MI{run.points ? ` · +${run.points}` : ""} · SEE IT
        </button>
      ) : (
        <button onClick={onDaily} disabled={!!user && !daily} style={{ ...go, width: "100%", marginTop: 12 }}>
          {user ? (run ? `KEEP DRIVING · ${run.miles} MI` : "TODAY'S DRIVE") : "SIGN IN FOR TODAY'S DRIVE"}
        </button>
      )}
      <button onClick={onPractice} disabled={busy} style={{ ...quiet, marginTop: 8 }}>
        {busy ? "LOADING…" : "PRACTICE (NO POINTS)"}
      </button>
    </div>
  );
}

function End({ mode, game, stop, onPractice, onHome, busy }) {
  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ fontSize: 22, fontWeight: 900 }}>
        🅿️ Parked at {stop.name}: {game.miles} mi
      </div>
      {mode === "daily" && (
        <div style={{ fontSize: 16, fontWeight: 800, color: game.points ? "#FACC15" : "#CBD5E1", marginTop: 2 }}>
          {game.points ? `+${game.points} points added.` : `No points today: ${POINTS[POINTS.length - 1][0]} miles pays.`}
          {game.end?.players ? ` ${game.end.players} ${game.end.players === 1 ? "driver" : "drivers"} today.` : ""}
        </div>
      )}
      {game.end?.missed?.length > 0 && (
        <div style={{ marginTop: 10 }}>
          <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: 1.5, color: "#FDBA74" }}>RARE ONES YOU COULD HAVE SAID</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
            {game.end.missed.map((a) => (
              <span key={a.key} style={{ padding: "4px 9px", borderRadius: 999, background: "rgba(255,255,255,0.06)", fontSize: 13.5, fontWeight: 700 }}>
                {a.name} <span style={{ color: TIERS[a.tier]?.color, fontSize: 12 }}>{answerLine(a)}</span>
              </span>
            ))}
          </div>
        </div>
      )}
      <button onClick={onPractice} disabled={busy} style={{ ...go, width: "100%", marginTop: 12 }}>
        {mode === "daily" ? "PRACTICE MORE" : "NEXT QUESTION"}
      </button>
      <button onClick={onHome} style={{ ...quiet, marginTop: 8 }}>
        DONE
      </button>
    </div>
  );
}

const panel = { padding: "14px 16px", borderRadius: 18, background: "rgba(10,8,18,0.72)", border: "1px solid rgba(255,255,255,0.12)", backdropFilter: "blur(10px)", WebkitBackdropFilter: "blur(10px)", boxShadow: "0 10px 40px rgba(0,0,0,0.45)" };
const small = { fontSize: 13, fontFamily: "'Barlow', sans-serif", color: "#CBD5E1", lineHeight: 1.45 };
const go = { padding: "13px 18px", borderRadius: 12, border: "none", background: "linear-gradient(135deg, #F97316, #DB2777)", color: "#fff", fontSize: 17, fontWeight: 900, letterSpacing: 1, cursor: "pointer", fontFamily: "'Barlow Condensed', sans-serif" };
const quiet = { width: "100%", padding: "11px 14px", borderRadius: 12, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(255,255,255,0.06)", color: "#F5F3FF", fontSize: 15, fontWeight: 800, letterSpacing: 1, cursor: "pointer", fontFamily: "'Barlow Condensed', sans-serif" };
