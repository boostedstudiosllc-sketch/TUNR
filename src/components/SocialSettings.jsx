import { useEffect, useState } from "react";
import { loadSocialSettings, saveSocialSettings, DEFAULT_SOCIAL } from "../lib/social.js";
import { AUDIENCES, DM_FOLLOWERS, DM_OTHERS } from "../lib/socialRules.js";
import LoadError from "./LoadError.jsx";

// Settings → Notes, stories & messages (161): who sees your note and
// stories, and where messages land (like Instagram's message controls).
export default function SocialSettings({ user, onToast }) {
  const [s, setS] = useState(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  useEffect(() => {
    loadSocialSettings(user.id)
      .then((r) => (setS(r), setError("")))
      .catch((e) => setError(e.message));
  }, [user.id, tick]);

  async function pick(key, value) {
    const before = s;
    setS({ ...s, [key]: value });
    try {
      await saveSocialSettings(user.id, { ...DEFAULT_SOCIAL, ...s, [key]: value });
      onToast?.("Saved");
    } catch (e) {
      setS(before);
      onToast?.(e.message, true);
    }
  }

  if (error) return <LoadError message={error} onRetry={() => setTick((t) => t + 1)} />;
  if (!s) return <div style={{ color: "var(--n-777777)", fontFamily: "'Barlow', sans-serif" }}>Loading…</div>;
  return (
    <div style={{ fontFamily: "'Barlow', sans-serif" }}>
      <Group title="WHO SEES YOUR NOTE AND STORIES" sub="Notes and stories last 24 hours. People you block never see them." options={AUDIENCES} value={s.audience} onPick={(v) => pick("audience", v)} />
      <div style={{ fontSize: 15, fontWeight: 900, letterSpacing: 1, marginTop: 26, fontFamily: "'Barlow Condensed', sans-serif" }}>MESSAGES</div>
      <div style={{ fontSize: 13, color: "var(--n-888888)", marginTop: 4, lineHeight: 1.5 }}>People you follow can always message you. Requests can be read without them knowing until you accept.</div>
      <Group title="YOUR FOLLOWERS" options={DM_FOLLOWERS} value={s.dm_followers} onPick={(v) => pick("dm_followers", v)} />
      <Group title="EVERYONE ELSE" options={DM_OTHERS} value={s.dm_others} onPick={(v) => pick("dm_others", v)} />
    </div>
  );
}

function Group({ title, sub, options, value, onPick }) {
  return (
    <div role="radiogroup" aria-label={title} style={{ marginTop: 16 }}>
      <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: 1.4, color: "var(--n-888888)" }}>{title}</div>
      {sub && <div style={{ fontSize: 13, color: "var(--n-888888)", marginTop: 4, lineHeight: 1.5 }}>{sub}</div>}
      <div style={{ marginTop: 8, border: "1px solid var(--n-222222)", borderRadius: 12, overflow: "hidden" }}>
        {options.map((o, i) => (
          <button
            key={o.id}
            role="radio"
            aria-checked={value === o.id}
            onClick={() => value !== o.id && onPick(o.id)}
            style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", minHeight: 56, padding: "10px 14px", background: value === o.id ? "rgba(0,128,240,0.08)" : "var(--n-111111)", border: "none", borderTop: i ? "1px solid var(--n-1e1e1e)" : "none", color: "var(--n-f0f0f0)", textAlign: "left", cursor: "pointer", fontFamily: "'Barlow', sans-serif" }}
          >
            <span style={{ flex: 1 }}>
              <span style={{ display: "block", fontSize: 15, fontWeight: 700 }}>{o.label}</span>
              <span style={{ display: "block", fontSize: 12.5, color: "var(--n-888888)", marginTop: 2 }}>{o.sub}</span>
            </span>
            <span aria-hidden="true" style={{ width: 20, height: 20, borderRadius: "50%", border: `2px solid ${value === o.id ? "#0080F0" : "var(--n-444444)"}`, display: "grid", placeItems: "center" }}>
              {value === o.id && <span style={{ width: 10, height: 10, borderRadius: "50%", background: "#0080F0" }} />}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
