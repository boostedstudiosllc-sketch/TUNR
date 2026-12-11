import { useEffect, useState } from "react";
import { quietButton, muted } from "./Sheet.jsx";
import LoadError from "./LoadError.jsx";
import DashIntro from "./DashIntro.jsx";
import { NightRoad } from "./Welcome.jsx";
import { loadFlags, saveFlags, useFlagRows } from "../lib/features.js";
import { FEATURES, FEATURE_GROUPS, FEATURE_KEYS, CORE_ON, STAGES, corePreset, rowFor, stagesFrom } from "../lib/featureRules.js";

// Settings → Admin → Features (166, 168): turn whole features on and off, or
// roll one out slowly: just admins first, then a share of members, then all.
// Off only hides a feature; nothing is deleted.
// Accent variables (--a-…) get a darker shade in light mode (npm run theme).
const AMBER = "var(--a-f59e0b)";
const STAGE_COLOR = { off: "var(--n-777777)", admins: "var(--a-a855f7)", everyone: "var(--a-10b981)" };
const colorOf = (stage) => STAGE_COLOR[stage] || AMBER; // a percent: still rolling out

export default function FeaturesAdmin({ onToast }) {
  const rows = useFlagRows();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState("");
  const [sure, setSure] = useState(null); // "core" | "all"
  const [open, setOpen] = useState(null); // the feature whose stages are showing
  const [pending, setPending] = useState(null); // the stage just tapped, while it saves
  // Effects on the welcome screen only show signed out, so admins preview them here.
  const [previewing, setPreviewing] = useState(null);

  useEffect(() => {
    loadFlags()
      .then(() => (setReady(true), setError("")))
      .catch((e) => setError(e.message));
  }, [tick]);
  useEffect(() => {
    if (!sure) return;
    const t = setTimeout(() => setSure(null), 4000);
    return () => clearTimeout(t);
  }, [sure]);

  async function save(list, done, key, stage = null) {
    setBusy(key);
    setPending(stage);
    try {
      await saveFlags(list);
      onToast?.(done);
      setOpen(null);
    } catch (e) {
      onToast?.(e.message, true);
    } finally {
      setBusy("");
      setPending(null);
    }
  }
  const second = (what, fn) => (sure === what ? (setSure(null), fn()) : setSure(what));

  if (error) return <LoadError message={error} onRetry={() => setTick((t) => t + 1)} />;
  if (!ready) return <div style={{ ...muted }}>Loading…</div>;

  const stages = stagesFrom(rows);
  const off = FEATURE_KEYS.filter((k) => stages[k] === "off").length;
  const rolling = FEATURE_KEYS.filter((k) => stages[k] !== "off" && stages[k] !== "everyone").length;
  const core = corePreset();
  const isCore = core.every((r) => stages[r.id] === (r.enabled ? "everyone" : "off"));
  const coreHides = core.filter((r) => !r.enabled && stages[r.id] !== "off").length;
  const notAll = off + rolling;
  const dim = (d) => (d ? { opacity: 0.4, cursor: "default" } : null);
  const labelOf = (stage) => STAGES.find((s) => s.id === stage)?.label || stage;
  const status = [off && `${off} off`, rolling && `${rolling} rolling out`, `${FEATURE_KEYS.length - notAll} on for everyone`].filter(Boolean).join(" · ");

  return (
    <div style={{ fontFamily: "'Barlow', sans-serif" }}>
      <div style={{ ...muted, lineHeight: 1.5 }}>
        Keep TUNR simple and bring features in slowly. Off hides it for everyone straight away; nothing is deleted. Finding and posting meets, profiles, garages, following and alerts are always on.
      </div>
      <div style={{ fontSize: 13.5, fontWeight: 800, marginTop: 10 }}>{notAll === 0 ? "Everything is on for everyone." : status}</div>

      <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
        <button
          disabled={!!busy || isCore}
          onClick={() => second("core", () => save(core, "Core only: everything else is hidden", "core"))}
          style={{ ...quietButton, flex: 1, marginTop: 0, padding: "12px 8px", ...dim(isCore), ...(sure === "core" ? armed : null) }}
        >
          {sure === "core" ? `SURE? HIDE ${coreHides}` : isCore ? "CORE ONLY ✓" : "CORE ONLY"}
        </button>
        <button
          disabled={!!busy || notAll === 0}
          onClick={() => second("all", () => save(FEATURE_KEYS.map((id) => rowFor(id, "everyone")), "Everything is on for everyone", "all"))}
          style={{ ...quietButton, flex: 1, marginTop: 0, padding: "12px 8px", ...dim(notAll === 0), ...(sure === "all" ? armed : null) }}
        >
          {sure === "all" ? `SURE? SHOW ${notAll}` : "TURN ALL ON"}
        </button>
      </div>
      <div style={{ ...muted, fontSize: 12, marginTop: 6 }}>
        Core only keeps these on: {CORE_ON.map((k) => FEATURES.find((f) => f.key === k)?.name).join(", ")}, plus the always-on basics.
      </div>
      <div style={{ ...muted, fontSize: 12, marginTop: 8, lineHeight: 1.5 }}>
        <strong style={{ color: "var(--n-cccccc)" }}>To roll one out slowly,</strong> tap it and pick a stage: <span style={{ color: STAGE_COLOR.admins, fontWeight: 800 }}>ADMINS</span> to try it yourself first, then{" "}
        <span style={{ color: AMBER, fontWeight: 800 }}>10%, 25%, 50%</span> of signed-in members (the same people each time, so each step only adds more), then{" "}
        <span style={{ color: STAGE_COLOR.everyone, fontWeight: 800 }}>ALL</span>.
      </div>

      {FEATURE_GROUPS.map((g) => (
        <div key={g} style={{ marginTop: 18 }}>
          <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: 1.4, color: "var(--n-888888)", marginBottom: 4 }}>{g}</div>
          {FEATURES.filter((f) => f.group === g).map((f) => {
            const stage = stages[f.key];
            const isOpen = open === f.key;
            return (
              <div key={f.key} style={{ borderBottom: "1px solid var(--n-1e1e1e)" }}>
                <button
                  aria-expanded={isOpen}
                  disabled={!!busy}
                  onClick={() => setOpen(isOpen ? null : f.key)}
                  style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", minHeight: 56, padding: "8px 0", background: "none", border: "none", color: "inherit", textAlign: "left", cursor: "pointer", fontFamily: "'Barlow', sans-serif" }}
                >
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: "block", fontSize: 15.5, fontWeight: 700, color: stage === "off" ? "var(--n-888888)" : "var(--n-f0f0f0)" }}>{f.name}</span>
                    <span style={{ display: "block", fontSize: 12.5, color: "var(--n-888888)", lineHeight: 1.35 }}>{f.hides}</span>
                  </span>
                  <span style={{ flexShrink: 0, minWidth: 58, textAlign: "center", padding: "5px 8px", borderRadius: 999, border: `1px solid ${colorOf(stage)}`, color: colorOf(stage), fontSize: 12, fontWeight: 800, letterSpacing: 0.5 }}>
                    {busy === f.key ? "…" : labelOf(stage)}
                  </span>
                  <span aria-hidden="true" style={{ width: 10, color: "var(--n-666666)", fontSize: 14 }}>
                    {isOpen ? "▴" : "▾"}
                  </span>
                </button>
                {isOpen && (
                  <div role="radiogroup" aria-label={`Who sees ${f.name}`} style={{ display: "grid", gridTemplateColumns: "repeat(6, minmax(0, 1fr))", gap: 4, padding: "0 0 12px", opacity: busy === f.key ? 0.6 : 1 }}>
                    {STAGES.map((s) => {
                      // While saving, the tapped stage shows as chosen straight away.
                      const picked = busy === f.key && pending ? s.id === pending : s.id === stage;
                      return (
                        <button
                          key={s.id}
                          role="radio"
                          aria-checked={picked}
                          disabled={!!busy}
                          onClick={() => (picked ? setOpen(null) : save([rowFor(f.key, s.id)], `${f.name}: ${s.says}`, f.key, s.id))}
                          style={{ minWidth: 0, minHeight: 40, padding: "8px 0", borderRadius: 10, border: `${picked ? 2 : 1}px solid ${picked ? (s.id === "off" ? "var(--n-f0f0f0)" : colorOf(s.id)) : "var(--n-333333)"}`, background: picked ? "var(--n-1a1a1a)" : "none", color: picked ? (s.id === "off" ? "var(--n-f0f0f0)" : colorOf(s.id)) : "var(--n-cccccc)", fontSize: 13, fontWeight: 800, cursor: "pointer", fontFamily: "'Barlow Condensed', sans-serif", letterSpacing: 0 }}
                        >
                          {s.label}
                        </button>
                      );
                    })}
                    {f.preview && (
                      <button onClick={() => setPreviewing(f.key)} style={{ ...quietButton, gridColumn: "1 / -1", marginTop: 4, padding: "10px 0", fontSize: 13 }}>
                        ▶ PREVIEW IT (IT'S ON THE SIGNED-OUT WELCOME SCREEN)
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}

      {previewing === "dash_intro" && <DashIntro preview onDone={() => setPreviewing(null)} />}
      {previewing === "headlights" && (
        <div role="dialog" aria-label="Headlights preview" style={{ position: "fixed", inset: 0, zIndex: 900, background: "rgb(5, 6, 8)", display: "flex", flexDirection: "column", justifyContent: "center", padding: "0 20px" }}>
          <div style={{ color: "rgb(185, 194, 207)", textAlign: "center", fontSize: 15, fontWeight: 700 }}>Move your finger across the screen</div>
          <NightRoad follow height="min(50vh, 380px)" />
          <button onClick={() => setPreviewing(null)} style={{ ...quietButton, maxWidth: 320, margin: "0 auto", width: "100%" }}>
            CLOSE PREVIEW
          </button>
        </div>
      )}
    </div>
  );
}

const armed = { border: "1px solid var(--a-f87171)", color: "var(--a-f87171)", fontWeight: 900 };
