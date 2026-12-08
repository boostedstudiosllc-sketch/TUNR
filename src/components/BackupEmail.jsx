import { useEffect, useState } from "react";
import { bigButton, quietButton, muted } from "./Sheet.jsx";
import LoadError from "./LoadError.jsx";
import { supabase } from "../lib/supabase.js";
import { loadBackupEmail, startBackupEmail, verifyBackupEmail, cancelBackupChange, removeBackupEmail, makeBackupLogin, recoverWithBackup } from "../lib/backupEmail.js";

// Settings → Backup email (163): a second email for getting back in if the
// sign-in email is lost. Add it, type the code it gets, done.
export default function BackupEmail({ user, onToast }) {
  const [b, setB] = useState(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [sure, setSure] = useState(null); // "remove" | "login": waiting for the second tap

  useEffect(() => {
    loadBackupEmail()
      .then((r) => (setB(r), setError("")))
      .catch((e) => setError(e.message));
  }, [user.id, tick]);

  async function run(fn, done) {
    setBusy(true);
    setProblem("");
    try {
      await fn();
      if (done) onToast?.(done);
      setTick((t) => t + 1);
      return true;
    } catch (e) {
      setProblem(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  const send = (to) => run(() => startBackupEmail(to), "Code sent. Check that inbox (and spam).").then((ok) => ok && (setCode(""), setChanging(false)));
  const verify = () => run(() => verifyBackupEmail(code), "Backup email added").then((ok) => ok && setCode(""));
  const second = (what, fn) => (sure === what ? (setSure(null), fn()) : setSure(what));
  // A second tap only counts for 4 seconds.
  useEffect(() => {
    if (!sure) return;
    const t = setTimeout(() => setSure(null), 4000);
    return () => clearTimeout(t);
  }, [sure]);

  if (error) return <LoadError message={error} onRetry={() => setTick((t) => t + 1)} />;
  if (!b) return <div style={{ color: "var(--n-777777)", fontFamily: "'Barlow', sans-serif" }}>Loading…</div>;

  const pending = b.pending_email && !changing;
  const asking = !pending && (!b.email || changing);

  return (
    <div style={{ fontFamily: "'Barlow', sans-serif" }}>
      <div style={{ ...muted, lineHeight: 1.5 }}>
        If you ever lose your sign-in email ({user.email}), TUNR can send a sign-in link to your backup instead. Use one you'll keep, like a personal or work address.
      </div>

      {b.email && !changing && (
        <div style={{ marginTop: 16, padding: 14, borderRadius: 12, background: "var(--n-141414)", border: "1px solid var(--n-262626)" }}>
          <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: 1.4, color: "var(--n-888888)" }}>YOUR BACKUP EMAIL</div>
          <div style={{ fontSize: 16, fontWeight: 700, marginTop: 4, overflowWrap: "anywhere" }}>
            <Addr email={b.email} /> <span style={{ color: "#10B981", fontSize: 13, whiteSpace: "nowrap" }}>✓ confirmed</span>
          </div>
        </div>
      )}

      {pending && (
        <div style={{ marginTop: 16 }}>
          <div style={{ fontSize: 14.5, lineHeight: 1.5 }}>
            We sent a 6-digit code to <b><Addr email={b.pending_email} /></b>. It works for 15 minutes.
            {b.email && <> Until you confirm it, <b><Addr email={b.email} /></b> stays your backup.</>}
          </div>
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            aria-label="6-digit code"
            placeholder="123456"
            style={{ ...field, marginTop: 10, letterSpacing: 6, fontSize: 22, textAlign: "center", fontWeight: 800 }}
          />
          <button disabled={busy || code.length !== 6} onClick={verify} style={{ ...bigButton, marginTop: 10, opacity: busy || code.length !== 6 ? 0.55 : 1 }}>
            {busy ? "CHECKING…" : "CONFIRM"}
          </button>
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <button disabled={busy} onClick={() => send(b.pending_email)} style={{ ...quietButton, flex: 1 }}>
              SEND A NEW CODE
            </button>
            <button disabled={busy} onClick={() => (setChanging(true), setEmail(""), setProblem(""))} style={{ ...quietButton, flex: 1 }}>
              DIFFERENT EMAIL
            </button>
          </div>
          {b.email && (
            <button disabled={busy} onClick={() => run(cancelBackupChange, `Kept ${b.email} as your backup`)} style={{ ...quietButton, marginTop: 8, padding: "14px 12px" }}>
              KEEP MY CURRENT BACKUP
            </button>
          )}
        </div>
      )}

      {asking && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (email.trim()) send(email);
          }}
          style={{ marginTop: 16 }}
        >
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            aria-label={b.email ? "New backup email" : "Backup email"}
            placeholder={b.email ? "New backup email" : "Backup email"}
            style={field}
          />
          <button type="submit" disabled={busy || !email.trim()} style={{ ...bigButton, marginTop: 10, opacity: busy || !email.trim() ? 0.55 : 1 }}>
            {busy ? "SENDING…" : "SEND CODE"}
          </button>
          {changing && (
            <button type="button" onClick={() => (setChanging(false), setProblem(""))} style={{ ...quietButton, marginTop: 8 }}>
              CANCEL
            </button>
          )}
        </form>
      )}

      {problem && !(b.email && !changing && !pending) && <Problem text={problem} />}

      {b.email && !changing && !pending && (
        <div style={{ marginTop: 12 }}>
          <button disabled={busy} onClick={() => (setChanging(true), setEmail(""), setSure(null))} style={quietButton}>
            CHANGE BACKUP EMAIL
          </button>
          <button
            disabled={busy}
            onClick={() =>
              second("login", () =>
                run(async () => {
                  const r = await makeBackupLogin();
                  await supabase?.auth.refreshSession().catch(() => {}); // quiet: the change is saved; the new email shows after the next sign-in
                  onToast?.(`You now sign in with ${r.email}`);
                }),
              )
            }
            style={{ ...quietButton, ...(sure === "login" ? armed : null), marginTop: 8, padding: "14px 12px" }}
          >
            {sure === "login" ? "TAP AGAIN TO SWITCH" : "MAKE IT MY SIGN-IN EMAIL"}
          </button>
          <button disabled={busy} onClick={() => second("remove", () => run(removeBackupEmail, "Backup email removed"))} style={{ ...quietButton, ...(sure === "remove" ? armed : null), marginTop: 8, padding: "14px 12px", color: "var(--a-f87171)" }}>
            {sure === "remove" ? "TAP AGAIN TO REMOVE IT" : "REMOVE"}
          </button>
          {problem && <Problem text={problem} />}
          <div style={{ ...muted, fontSize: 12.5, marginTop: 10, lineHeight: 1.5 }}>
            Lost your sign-in email? Make the backup your sign-in email, then add a new backup.
          </div>
        </div>
      )}
    </div>
  );
}

// On the sign-in screen: "Lost access to your email?"
export function RecoverWithBackup({ initialEmail = "", onDone }) {
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState("");
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setProblem("");
    try {
      await recoverWithBackup(email);
      setSent(true);
    } catch (err) {
      setProblem(err.message);
    } finally {
      setBusy(false);
    }
  }
  if (sent)
    return (
      <div role="status" style={{ fontFamily: "'Barlow', sans-serif", fontSize: 14.5, lineHeight: 1.5 }}>
        If <b><Addr email={email.trim()} /></b> is a confirmed backup email on a TUNR account, a sign-in link is on its way. Check that inbox and spam. It works once, within an hour.
        <button type="button" onClick={onDone} style={{ ...quietButton, marginTop: 12 }}>
          BACK TO SIGN IN
        </button>
      </div>
    );
  return (
    <form onSubmit={submit} style={{ fontFamily: "'Barlow', sans-serif" }}>
      <div style={{ fontSize: 17, fontWeight: 900, letterSpacing: 1, fontFamily: "'Barlow Condensed', sans-serif", marginBottom: 6 }}>SIGN IN WITH YOUR BACKUP EMAIL</div>
      <div style={{ ...muted, lineHeight: 1.5 }}>Can't get into your sign-in email? Enter the backup email you added in Settings and we'll send a sign-in link there.</div>
      <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" aria-label="Backup email" placeholder="Backup email" style={{ ...field, marginTop: 10 }} />
      {problem && (
        <div role="alert" style={{ color: "var(--a-f87171)", fontSize: 13.5, fontWeight: 700, marginTop: 8 }}>
          {problem}
        </div>
      )}
      <button type="submit" disabled={busy || !email.trim()} style={{ ...bigButton, marginTop: 10, opacity: busy || !email.trim() ? 0.55 : 1 }}>
        {busy ? "SENDING…" : "SEND SIGN-IN LINK"}
      </button>
      <button type="button" onClick={onDone} style={{ ...quietButton, marginTop: 8 }}>
        BACK TO LOG IN
      </button>
      <div style={{ ...muted, fontSize: 12.5, marginTop: 10, lineHeight: 1.5 }}>No backup email? Email{" "}
        <a href="mailto:boostedstudiosllc@gmail.com?subject=TUNR%20account%20recovery" style={{ color: "var(--a-3cabfd)", fontWeight: 700 }}>
          boostedstudiosllc@gmail.com
        </a>{" "}
        with your username and we'll help you prove the account is yours.</div>
    </form>
  );
}

// An address that breaks after the @ rather than mid-word.
function Addr({ email }) {
  const [name, ...rest] = String(email || "").split("@");
  return rest.length ? (
    <span style={{ overflowWrap: "anywhere" }}>
      {name}@<wbr />
      {rest.join("@")}
    </span>
  ) : (
    <span style={{ overflowWrap: "anywhere" }}>{email}</span>
  );
}
function Problem({ text }) {
  return (
    <div role="alert" style={{ color: "var(--a-f87171)", fontSize: 13.5, fontWeight: 700, marginTop: 10, lineHeight: 1.4 }}>
      {text}
    </div>
  );
}
const armed = { border: "1px solid var(--a-f87171)", color: "var(--a-f87171)", fontWeight: 900 };
const field = { width: "100%", boxSizing: "border-box", padding: "13px 14px", borderRadius: 12, border: "1px solid var(--n-2a2a2a)", background: "var(--n-161616)", color: "var(--n-f0f0f0)", fontSize: 16, fontFamily: "'Barlow', sans-serif", outline: "none" };
