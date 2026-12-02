import { useEffect, useState } from "react";
import { muted, field, quietButton, Chip } from "./Sheet.jsx";
import LoadError from "./LoadError.jsx";
import { loadClaimsAdmin, decideClaim } from "../lib/meetClaims.js";

const open = (link) => window.dispatchEvent(new CustomEvent("tunr:open", { detail: { link } }));

// Settings → Admin → Meet claims (153): check the code is in the Instagram
// bio of the account that runs the meet, then approve (the meet becomes
// theirs) or say why not.
export default function MeetClaimsAdmin({ onToast }) {
  const [status, setStatus] = useState("pending");
  const [list, setList] = useState(null);
  const [error, setError] = useState("");
  const [notes, setNotes] = useState({});
  const [busy, setBusy] = useState("");

  function refresh() {
    setError("");
    return loadClaimsAdmin(status)
      .then(setList)
      .catch((e) => setError(e.message));
  }
  useEffect(() => {
    setList(null);
    refresh();
  }, [status]);

  async function decide(c, approve) {
    setBusy(c.id);
    try {
      await decideClaim(c.id, approve, notes[c.id]);
      onToast(approve ? "Approved: the meet is theirs" : "Claim turned down; they've been told");
      await refresh();
    } catch (e) {
      onToast(e.message);
    } finally {
      setBusy("");
    }
  }

  return (
    <div>
      <div style={muted}>
        Before approving, open the Instagram account and check the code is in its bio, and that the account really posts this meet (its posts, or the meet's source link). Approving makes the claimant the meet's host on TUNR.
      </div>
      <div style={{ display: "flex", gap: 6, margin: "10px 0" }}>
        {["pending", "approved", "rejected"].map((s) => (
          <Chip key={s} active={status === s} onClick={() => setStatus(s)}>
            {s.toUpperCase()}
          </Chip>
        ))}
      </div>
      <LoadError message={error} onRetry={refresh} />
      {list === null && !error && <div style={muted}>Loading…</div>}
      {list?.length === 0 && <div style={muted}>{status === "pending" ? "No claims waiting." : "None."}</div>}
      {(list || []).map((c) => (
        <div key={c.id} style={card}>
          <button onClick={() => open(`meet:${c.event_id}`)} style={{ background: "none", border: "none", padding: 0, color: "var(--n-f0f0f0)", fontSize: 16, fontWeight: 900, cursor: "pointer", textAlign: "left", fontFamily: "'Barlow Condensed', sans-serif" }}>
            {c.event_title} ›
          </button>
          <div style={{ ...muted, fontSize: 12.5 }}>
            Listed as {c.event_host || "no host"} · {c.recurrence ? "recurring" : new Date(c.start_at).toLocaleDateString("en-US", { timeZone: "America/New_York" })}
            {/^https?:\/\//i.test(c.source_url || "") && (
              <>
                {" · "}
                <a href={c.source_url} target="_blank" rel="noopener noreferrer" style={{ color: "var(--a-3cabfd)" }}>
                  source
                </a>
              </>
            )}
          </div>
          <div style={{ ...muted, fontSize: 13, color: "var(--n-cccccc)", marginTop: 4 }}>
            Claimed by @{c.claimant || "deleted account"}
            {c.method === "verified_host" ? " · verified host (instant)" : ""}
            {c.other_claims > 0 && <span style={{ color: "var(--a-fbbf24)" }}> · {c.other_claims} other claim{c.other_claims === 1 ? "" : "s"} waiting</span>}
          </div>
          {c.instagram && (
            <div style={{ ...muted, fontSize: 13 }}>
              Instagram:{" "}
              <a href={`https://instagram.com/${encodeURIComponent(c.instagram)}`} target="_blank" rel="noopener noreferrer" style={{ color: "var(--a-3cabfd)", fontWeight: 800 }}>
                @{c.instagram}
              </a>{" "}
              · code in bio: <b style={{ letterSpacing: 2, color: "var(--n-f0f0f0)" }}>{c.code}</b>
            </div>
          )}
          {c.note && <div style={{ ...muted, fontSize: 13, fontStyle: "italic" }}>"{c.note}"</div>}
          {c.admin_note && <div style={{ ...muted, fontSize: 12.5 }}>Note: {c.admin_note}</div>}
          {c.status === "pending" && (
            <>
              <input style={{ ...field, marginTop: 6 }} maxLength={300} value={notes[c.id] || ""} onChange={(e) => setNotes((n) => ({ ...n, [c.id]: e.target.value }))} placeholder="Note to the claimant (needed to turn it down)" />
              <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                <button disabled={busy === c.id} onClick={() => decide(c, true)} style={{ ...small, color: "var(--a-86efac)" }}>
                  ✓ APPROVE
                </button>
                <button disabled={busy === c.id} onClick={() => decide(c, false)} style={{ ...small, color: "var(--a-f87171)" }}>
                  TURN DOWN
                </button>
              </div>
            </>
          )}
        </div>
      ))}
    </div>
  );
}

const card = { background: "var(--n-141414)", border: "1px solid var(--n-222222)", borderRadius: 12, padding: "12px 14px", marginTop: 10 };
const small = { ...quietButton, width: "auto", marginTop: 0, padding: "7px 12px", fontSize: 12.5 };
