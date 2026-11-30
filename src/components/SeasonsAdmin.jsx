import { useEffect, useState } from "react";
import { loadSeasonsAdmin, setSeasonReward, markPrizeSent, loadCheckinFlags } from "../lib/seasons.js";
import { muted, label, field, bigButton, quietButton } from "./Sheet.jsx";
import LoadError from "./LoadError.jsx";

// Settings → Admin → Seasons: set each season's prize (points and/or a
// prize you send), see winners, and mark prizes sent.
export default function SeasonsAdmin({ onToast }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState("");
  const [forms, setForms] = useState({});
  const [busy, setBusy] = useState("");
  const [flags, setFlags] = useState(null);
  const [flagError, setFlagError] = useState("");

  function loadFlags() {
    setFlagError("");
    return loadCheckinFlags(30).then(setFlags).catch((e) => setFlagError(e.message));
  }

  function refresh() {
    setError("");
    return loadSeasonsAdmin()
      .then((l) => {
        setList(l);
        setForms(Object.fromEntries(l.map((s) => [s.key, { text: s.reward_text || "", points: String(s.reward_points ?? 100) }])));
      })
      .catch((e) => setError(e.message));
  }
  useEffect(() => {
    refresh();
    loadFlags();
  }, []);

  async function act(key, fn, done) {
    setBusy(key);
    try {
      await fn();
      onToast(done);
      await refresh();
    } catch (e) {
      onToast(e.message);
    } finally {
      setBusy("");
    }
  }

  return (
    <div>
      <div style={muted}>Seasons follow the calendar: Winter (Dec–Feb), Spring (Mar–May), Summer (Jun–Aug), Fall (Sep–Nov). Whoever checked in at the most meets wins; ties for first all win. Points are paid automatically the day after a season ends, and you're alerted to send any prize.</div>
      <LoadError message={error} onRetry={refresh} />
      {list === null && !error && <div style={{ ...muted, marginTop: 10 }}>Loading…</div>}
      <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 12 }}>
        {(list || []).map((s) => (
          <div key={s.key} style={{ background: "var(--n-141414)", border: "1px solid var(--n-222222)", borderRadius: 12, padding: "12px 14px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
              <strong style={{ fontSize: 16 }}>{s.name}</strong>
              <span style={{ ...muted, fontSize: 12 }}>{s.finished ? "Finished" : `${s.starts} → ${s.ends}`}</span>
            </div>
            {s.finished ? (
              <>
                <div style={{ ...muted, fontSize: 13 }}>Prize: {[s.reward_text, s.reward_points ? `${s.reward_points} points` : ""].filter(Boolean).join(" + ") || "none"}</div>
                {s.winners.length === 0 && <div style={{ ...muted, fontSize: 13 }}>No winner (nobody checked in).</div>}
                {s.winners.map((w) => (
                  <div key={w.user_id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 6, fontFamily: "'Barlow', sans-serif", fontSize: 14 }}>
                    <span>
                      🏆 @{w.username} · {w.checkins} meets
                    </span>
                    {s.reward_text &&
                      (w.reward_sent_at ? (
                        <button disabled={busy === s.key} onClick={() => act(s.key, () => markPrizeSent(s.key, w.user_id, false), "Marked not sent")} style={{ ...quietButton, width: "auto", marginTop: 0, padding: "5px 10px", fontSize: 12, color: "#22C55E" }}>
                          ✓ SENT
                        </button>
                      ) : (
                        <button disabled={busy === s.key} onClick={() => act(s.key, () => markPrizeSent(s.key, w.user_id), "Marked sent")} style={{ ...quietButton, width: "auto", marginTop: 0, padding: "5px 10px", fontSize: 12 }}>
                          MARK PRIZE SENT
                        </button>
                      ))}
                  </div>
                ))}
              </>
            ) : (
              <>
                <div style={{ ...label, marginTop: 8 }}>PRIZE YOU'LL SEND (OPTIONAL)</div>
                <input style={field} maxLength={200} placeholder="A TUNR hat, a free detail…" value={forms[s.key]?.text ?? ""} onChange={(e) => setForms((f) => ({ ...f, [s.key]: { ...f[s.key], text: e.target.value } }))} />
                <div style={{ ...label, marginTop: 8 }}>POINTS (0–5000)</div>
                <input style={field} inputMode="numeric" value={forms[s.key]?.points ?? ""} onChange={(e) => setForms((f) => ({ ...f, [s.key]: { ...f[s.key], points: e.target.value.replace(/\D/g, "") } }))} />
                <button disabled={busy === s.key} onClick={() => act(s.key, () => setSeasonReward(s.key, forms[s.key]?.text, forms[s.key]?.points), "Prize saved")} style={{ ...bigButton, marginTop: 10 }}>
                  {busy === s.key ? "SAVING…" : "SAVE PRIZE"}
                </button>
              </>
            )}
          </div>
        ))}
      </div>
      <div style={{ ...label, marginTop: 18 }}>🚩 CHECK-INS THAT DIDN'T ADD UP (30 DAYS)</div>
      <div style={{ ...muted, fontSize: 13 }}>Refused because the meet was too far from the member's last check-in to have driven there in the time. Usually a faked location. Worth a look before a season's winners are paid (3 days after it ends).</div>
      <LoadError message={flagError} onRetry={loadFlags} />
      {flags?.length === 0 && <div style={{ ...muted, fontSize: 13, marginTop: 6 }}>None. 👍</div>}
      {(flags || []).map((f, i) => (
        <div key={i} style={{ marginTop: 6, fontFamily: "'Barlow', sans-serif", fontSize: 14, borderBottom: "1px solid var(--n-222222)", paddingBottom: 6 }}>
          <strong>@{f.username || "deleted account"}</strong>
          {f.times > 1 && <span style={{ color: "#F59E0B" }}> · {f.times}× in 30 days</span>}
          <div style={{ ...muted, fontSize: 12 }}>
            {f.from || "a meet"} → {f.to || "a meet"} · {Math.round(f.miles)} mi in {f.minutes} min · {new Date(f.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
          </div>
        </div>
      ))}
    </div>
  );
}
