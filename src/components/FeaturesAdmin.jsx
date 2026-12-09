import { useEffect, useState } from "react";
import { quietButton, muted } from "./Sheet.jsx";
import LoadError from "./LoadError.jsx";
import { loadFlags, saveFlags, useFlags } from "../lib/features.js";
import { FEATURES, FEATURE_GROUPS, FEATURE_KEYS, CORE_ON, corePreset, offCount } from "../lib/featureRules.js";

// Settings → Admin → Features (166): turn whole features on and off for
// everyone. Off only hides a feature; nothing is deleted.
export default function FeaturesAdmin({ onToast }) {
  const flags = useFlags();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState("");
  const [sure, setSure] = useState(null); // "core" | "all"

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

  async function save(rows, done, key) {
    setBusy(key);
    try {
      await saveFlags(rows);
      onToast?.(done);
    } catch (e) {
      onToast?.(e.message, true);
    } finally {
      setBusy("");
    }
  }
  const second = (what, fn) => (sure === what ? (setSure(null), fn()) : setSure(what));

  if (error) return <LoadError message={error} onRetry={() => setTick((t) => t + 1)} />;
  if (!ready) return <div style={{ ...muted }}>Loading…</div>;
  const off = offCount(flags);
  const core = corePreset();
  const isCore = core.every((r) => (flags[r.id] !== false) === r.enabled);
  const coreHides = core.filter((r) => !r.enabled && flags[r.id] !== false).length;
  const dim = (d) => (d ? { opacity: 0.4, cursor: "default" } : null);

  return (
    <div style={{ fontFamily: "'Barlow', sans-serif" }}>
      <div style={{ ...muted, lineHeight: 1.5 }}>
        Switch features off to keep TUNR simple. Off hides it for everyone straight away; nothing is deleted, and it all comes back when you switch it on. Finding and posting meets, profiles, garages, following and alerts are always on.
      </div>
      <div style={{ fontSize: 13.5, fontWeight: 800, marginTop: 10 }}>
        {off === 0 ? "Everything is on." : `${off} of ${FEATURE_KEYS.length} switched off.`}
      </div>

      <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
        <button
          disabled={!!busy || isCore}
          onClick={() => second("core", () => save(corePreset(), "Core only: everything else is hidden", "core"))}
          style={{ ...quietButton, flex: 1, marginTop: 0, padding: "12px 8px", ...dim(isCore), ...(sure === "core" ? armed : null) }}
        >
          {sure === "core" ? `TAP AGAIN TO HIDE ${coreHides}` : isCore ? "CORE ONLY ✓" : "CORE ONLY"}
        </button>
        <button
          disabled={!!busy || off === 0}
          onClick={() => second("all", () => save(FEATURE_KEYS.map((id) => ({ id, enabled: true })), "Everything is on", "all"))}
          style={{ ...quietButton, flex: 1, marginTop: 0, padding: "12px 8px", ...dim(off === 0), ...(sure === "all" ? armed : null) }}
        >
          {sure === "all" ? `TAP AGAIN TO SHOW ${off}` : "TURN ALL ON"}
        </button>
      </div>
      <div style={{ ...muted, fontSize: 12, marginTop: 6 }}>Core only keeps these on: {CORE_ON.map((k) => FEATURES.find((f) => f.key === k)?.name).join(", ")}, plus the always-on basics.</div>

      {FEATURE_GROUPS.map((g) => (
        <div key={g} style={{ marginTop: 18 }}>
          <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: 1.4, color: "var(--n-888888)", marginBottom: 4 }}>{g}</div>
          {FEATURES.filter((f) => f.group === g).map((f) => {
            const on = flags[f.key] !== false;
            return (
              <button
                key={f.key}
                role="switch"
                aria-checked={on}
                disabled={!!busy}
                onClick={() => save([{ id: f.key, enabled: !on }], `${f.name} ${on ? "off" : "on"}`, f.key)}
                style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", minHeight: 56, padding: "8px 0", background: "none", border: "none", borderBottom: "1px solid var(--n-1e1e1e)", color: "inherit", textAlign: "left", cursor: "pointer", fontFamily: "'Barlow', sans-serif" }}
              >
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: "block", fontSize: 15.5, fontWeight: 700, color: on ? "var(--n-f0f0f0)" : "var(--n-888888)" }}>{f.name}</span>
                  <span style={{ display: "block", fontSize: 12.5, color: "var(--n-888888)", lineHeight: 1.35 }}>{f.hides}</span>
                </span>
                <span aria-hidden="true" style={{ flexShrink: 0, width: 46, height: 28, borderRadius: 999, background: on ? "#10B981" : "var(--n-333333)", position: "relative", transition: "background 0.2s" }}>
                  <span style={{ position: "absolute", top: 3, left: on ? 21 : 3, width: 22, height: 22, borderRadius: "50%", background: "rgb(255, 255, 255)" /* white knob in both themes, like iOS */, boxShadow: "0 1px 2px rgba(0,0,0,0.3)", transition: "left 0.2s" }} />
                </span>
                <span style={{ width: 30, flexShrink: 0, fontSize: 12, fontWeight: 800, color: on ? "#10B981" : "var(--n-777777)" }}>{busy === f.key ? "…" : on ? "ON" : "OFF"}</span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

const armed = { border: "1px solid var(--a-f87171)", color: "var(--a-f87171)", fontWeight: 900 };
