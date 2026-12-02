import { useEffect, useState } from "react";
import Sheet, { sheetTitle, muted, label, field, bigButton, quietButton } from "./Sheet.jsx";
import LoadError from "./LoadError.jsx";
import { loadMyClaim, claimMeet, withdrawClaim } from "../lib/meetClaims.js";
import { claimStage, cleanHandle, codeSteps, claimError } from "../lib/claimRules.js";

// "Is this your meet?" on meets nobody owns on TUNR (153). Verified hosts
// claim instantly; anyone else proves it with a code in their Instagram bio.
export function ClaimMeetCard({ event, user, onNeedAccount, onToast, onClaimed }) {
  const [open, setOpen] = useState(false);
  if (!event.imported || event.cancelledAt) return null;
  return (
    <>
      <button onClick={() => (user ? setOpen(true) : onNeedAccount())} style={card}>
        <span aria-hidden="true" style={{ fontSize: 24 }}>🏁</span>
        <span style={{ flex: 1, textAlign: "left" }}>
          <span style={{ display: "block", fontSize: 15, fontWeight: 900 }}>Is this your meet?</span>
          <span style={{ display: "block", fontSize: 12.5, color: "var(--n-888888)", fontFamily: "'Barlow', sans-serif" }}>Claim it to edit it, add co-hosts, sell tickets and send lot alerts.</span>
        </span>
        <span style={{ color: "var(--a-3cabfd)", fontWeight: 900, fontSize: 13 }}>CLAIM ›</span>
      </button>
      {open && (
        <ClaimMeetSheet
          event={event}
          onClose={() => setOpen(false)}
          onToast={onToast}
          onClaimed={() => {
            setOpen(false);
            onClaimed?.();
          }}
        />
      )}
    </>
  );
}

function ClaimMeetSheet({ event, onClose, onToast, onClaimed }) {
  const [state, setState] = useState(null);
  const [error, setError] = useState("");
  const [handle, setHandle] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  function load() {
    setError("");
    return loadMyClaim(event.id)
      .then((s) => {
        setState(s);
        setHandle((h) => h || s?.claim?.instagram || s?.suggested_instagram || "");
      })
      .catch((e) => setError(e.message));
  }
  useEffect(() => {
    load();
  }, [event.id]);

  async function claim() {
    const h = cleanHandle(handle);
    if (!state?.instant && !h) return setProblem(claimError("bad_instagram"));
    setBusy(true);
    setProblem("");
    try {
      const r = await claimMeet(event.id, h || null, note.trim() || null);
      if (r.status === "claimed") {
        onToast("✅ It's yours. You now manage this meet.");
        onClaimed();
        return;
      }
      await load();
    } catch (e) {
      setProblem(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function withdraw() {
    setBusy(true);
    try {
      await withdrawClaim(event.id);
      onToast("Claim withdrawn");
      await load();
    } catch (e) {
      onToast(e.message);
    } finally {
      setBusy(false);
    }
  }

  const stage = claimStage(state);
  const c = state?.claim;
  return (
    <Sheet onClose={onClose} label="Claim this meet" zIndex={320}>
      <div style={sheetTitle}>🏁 CLAIM THIS MEET</div>
      <div style={{ ...muted, marginTop: -6 }}>{event.title}</div>
      <LoadError message={error} onRetry={load} />
      {stage === "loading" && !error && <div style={muted}>Loading…</div>}

      {stage === "instant" && (
        <>
          <div style={{ ...muted, marginTop: 10 }}>You're the verified host for the Instagram this meet is listed under, so you can claim it straight away.</div>
          <button disabled={busy} onClick={claim} style={bigButton}>
            {busy ? "CLAIMING…" : "CLAIM IT"}
          </button>
        </>
      )}

      {(stage === "start" || stage === "rejected") && (
        <>
          {stage === "rejected" && <div style={{ ...note1, borderColor: "#EF4444", color: "var(--a-f87171)" }}>Your last claim wasn't approved{c?.admin_note ? `: ${c.admin_note}` : "."} You can try again.</div>}
          <div style={{ ...muted, marginTop: 10 }}>
            Claim it if you run this meet. To keep meets safe from impersonators, you prove it with the Instagram account that posts it: we give you a code to put in that account's bio, and TUNR checks it. Nothing changes until it's verified.
          </div>
          <div style={{ ...label, marginTop: 12 }}>THE MEET'S INSTAGRAM</div>
          <input style={field} value={handle} maxLength={31} onChange={(e) => setHandle(e.target.value)} placeholder="@yourmeet" autoCapitalize="none" />
          <div style={{ ...label, marginTop: 10 }}>ANYTHING THAT HELPS US CHECK (OPTIONAL)</div>
          <textarea style={{ ...field, minHeight: 60 }} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Your website, the venue you work with, how long you've run it…" />
          {problem && <div role="alert" style={{ color: "var(--a-f87171)", fontSize: 13, margin: "8px 0", fontFamily: "'Barlow', sans-serif" }}>{problem}</div>}
          <button disabled={busy} onClick={claim} style={bigButton}>
            {busy ? "ONE MOMENT…" : "GET MY CODE"}
          </button>
          <div style={{ ...muted, fontSize: 11.5, marginTop: 8 }}>Claiming a meet that isn't yours is impersonation and gets accounts removed (Terms of Service).</div>
        </>
      )}

      {stage === "pending" && (
        <>
          <div style={{ ...muted, marginTop: 10, color: "var(--n-cccccc)" }}>Your claim is waiting for a check. Your code:</div>
          <div style={{ fontSize: 30, fontWeight: 900, letterSpacing: 4, textAlign: "center", margin: "10px 0", padding: "10px 0", border: "2px dashed #0080F0", borderRadius: 12 }}>{c.code}</div>
          <ol style={{ ...muted, color: "var(--n-cccccc)", paddingLeft: 20, margin: 0 }}>
            {codeSteps(c.code, c.instagram).map((s) => (
              <li key={s} style={{ marginBottom: 4 }}>
                {s}
              </li>
            ))}
          </ol>
          <a href={`https://instagram.com/${encodeURIComponent(c.instagram)}`} target="_blank" rel="noopener noreferrer" style={{ ...quietButton, display: "block", textAlign: "center", textDecoration: "none" }}>
            OPEN @{c.instagram.toUpperCase()}
          </a>
          <button disabled={busy} onClick={withdraw} style={{ ...quietButton, color: "var(--a-f87171)" }}>
            WITHDRAW MY CLAIM
          </button>
        </>
      )}

      {stage === "yours" && <div style={{ ...muted, marginTop: 10, color: "var(--a-86efac)" }}>✅ This meet is yours. Close this and use EDIT on the meet.</div>}
      {(stage === "owned" || stage === "reserved" || stage === "closed") && <div style={{ ...muted, marginTop: 10 }}>{claimError(state.reason)}</div>}
    </Sheet>
  );
}

const card = { display: "flex", alignItems: "center", gap: 12, width: "100%", marginTop: 12, padding: "12px 14px", background: "var(--n-141414)", border: "1px dashed var(--n-2a2a2a)", borderRadius: 12, color: "var(--n-f0f0f0)", cursor: "pointer", fontFamily: "'Barlow Condensed', sans-serif" };
const note1 = { border: "1px solid", borderRadius: 10, padding: "8px 12px", fontSize: 13, marginTop: 10, fontFamily: "'Barlow', sans-serif" };
