import { useEffect, useState } from "react";
import PasswordChecklist from "./PasswordChecklist.jsx";
import { RecoverWithBackup } from "./BackupEmail.jsx";
import { passwordProblem } from "../lib/passwordRules.js";
import {
  signUpWithPassword,
  signInWithPassword,
  sendPasswordReset,
  signInWithGoogle,
  googleEnabled,
} from "../lib/store.js";
import { checkEmail, domainExists } from "../lib/emailCheck.js";
import { requestConfirmationEmail, CLEANUP_WHY } from "../lib/account.js";
import TermsOfService from "./TermsOfService.jsx";
import PrivacyPolicy from "./PrivacyPolicy.jsx";

const input = {
  width: "100%",
  background: "var(--n-161616)",
  border: "1px solid var(--n-2a2a2a)",
  borderRadius: 10,
  padding: "13px 15px",
  color: "var(--n-f0f0f0)",
  fontSize: 15,
  outline: "none",
  fontFamily: "'Barlow', sans-serif",
  boxSizing: "border-box",
};

const label = {
  fontSize: 10.5,
  color: "var(--n-666666)",
  letterSpacing: 1.4,
  fontWeight: 700,
  marginBottom: 5,
  fontFamily: "'Barlow Condensed', sans-serif",
};

// Sign up or log in with email (and Google, unless hideGoogle). The terms
// aren't agreed to here: a new account reads and agrees to them on the next
// screen.
export default function AuthForm({ onDone, initialUsername = "", initialMode = "signup", hideGoogle = false }) {
  const [mode, setMode] = useState(initialMode); // signup | login | reset
  const [username, setUsername] = useState(initialUsername);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showGoogle, setShowGoogle] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [emailProblem, setEmailProblem] = useState(null);
  const [showWhy, setShowWhy] = useState(false);
  const [recovering, setRecovering] = useState(false); // "Lost access to your email?"

  useEffect(() => {
    let alive = true;
    googleEnabled().then((on) => {
      if (alive) setShowGoogle(on);
    });
    return () => {
      alive = false;
    };
  }, []);

  const cleanUsername = username.toLowerCase().replace(/[^a-z0-9_.]/g, "");
  const usernameOk = cleanUsername.length >= 3;
  const emailOk = email.includes("@") && email.includes(".");
  const passwordOk = passwordProblem(password) === null;

  const canSubmit =
    mode === "signup"
      ? usernameOk && emailOk && passwordOk
      : mode === "login"
      ? emailOk && password.length > 0
      : emailOk;

  async function submit() {
    if (!canSubmit || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (mode === "signup") {
        // Typos and throwaway addresses never get an account: it could
        // never be confirmed, and would be removed a week later.
        const check = checkEmail(email);
        if (!check.ok) {
          setEmailProblem(check);
          return;
        }
        if (!(await domainExists(email))) {
          setEmailProblem({ ok: false, message: `“${email.trim().split("@")[1]}” isn't a real email domain — check the part after the @.` });
          return;
        }
        const res = await signUpWithPassword(email.trim(), password, cleanUsername);
        if (res.needsConfirmation) {
          setNotice(
            `Account created. Confirm your email (${email.trim()}), then log in with your password — no more emails after that.`
          );
          setMode("login");
          setPassword("");
        } else {
          // The confirm-your-email message. If it can't go out now, the
          // banner at the top says why and the daily job tries again.
          // quiet: the banner at the top shows why the email didn't go out
          requestConfirmationEmail().catch((e) => console.warn("confirmation email:", e.message));
          if (onDone) onDone();
        }
      } else if (mode === "login") {
        await signInWithPassword(email.trim(), password);
        if (onDone) onDone();
      } else {
        await sendPasswordReset(email.trim());
        setNotice("Password reset link sent. Check your email.");
        setMode("login");
      }
    } catch (e) {
      setError(e.message || "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  if (recovering) return <RecoverWithBackup onDone={() => setRecovering(false)} />;

  return (
    <div>
      {showGoogle && !hideGoogle && mode !== "reset" && (
        <>
          <button
            className="action-btn"
            onClick={async () => {
              setError("");
              try {
                await signInWithGoogle();
              } catch (e) {
                setError(e.message);
              }
            }}
            style={{
              width: "100%",
              padding: "13px 0",
              background: "var(--n-ffffff)",
              color: "var(--n-111111)",
              border: "none",
              borderRadius: 10,
              fontSize: 14,
              fontWeight: 700,
              fontFamily: "'Barlow Condensed', sans-serif",
              letterSpacing: 0.5,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 10,
              marginBottom: 12,
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
            </svg>
            Continue with Google
          </button>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
            <div style={{ flex: 1, height: 1, background: "var(--n-222222)" }} />
            <span style={{ fontSize: 10.5, color: "var(--n-555555)", letterSpacing: 1.5 }}>OR</span>
            <div style={{ flex: 1, height: 1, background: "var(--n-222222)" }} />
          </div>
        </>
      )}

      {/* Mode switch */}
      {mode !== "reset" && (
        <div
          style={{
            display: "flex",
            gap: 6,
            background: "var(--n-161616)",
            border: "1px solid var(--n-2a2a2a)",
            borderRadius: 10,
            padding: 4,
            marginBottom: 14,
          }}
        >
          {[
            ["signup", "SIGN UP"],
            ["login", "LOG IN"],
          ].map(([m, text]) => (
            <button
              key={m}
              onClick={() => {
                setMode(m);
                setError("");
                setNotice("");
              }}
              style={{
                flex: 1,
                padding: "9px 0",
                borderRadius: 7,
                border: "none",
                cursor: "pointer",
                background: mode === m ? "#0080F0" : "transparent",
                color: mode === m ? "#fff" : "#777",
                fontSize: 12,
                fontWeight: 800,
                letterSpacing: 1.2,
                fontFamily: "'Barlow Condensed', sans-serif",
              }}
            >
              {text}
            </button>
          ))}
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {mode === "signup" && (
          <div>
            <div style={label}>USERNAME</div>
            <div style={{ position: "relative" }}>
              <span
                style={{
                  position: "absolute",
                  left: 14,
                  top: "50%",
                  transform: "translateY(-50%)",
                  color: "var(--n-555555)",
                  fontSize: 15,
                  fontWeight: 700,
                }}
              >
                @
              </span>
              <input
                style={{ ...input, paddingLeft: 30 }}
                placeholder="your_handle"
                autoCapitalize="none"
                autoCorrect="off"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </div>
            {username && !usernameOk && (
              <div style={{ fontSize: 11, color: "var(--n-777777)", marginTop: 5, fontFamily: "'Barlow', sans-serif" }}>
                At least 3 characters — letters, numbers, _ and . only.
              </div>
            )}
          </div>
        )}

        <div>
          <div style={label}>EMAIL</div>
          <input
            style={input}
            type="email"
            inputMode="email"
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="email"
            placeholder="you@email.com"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setEmailProblem(null);
            }}
            onBlur={() => {
              if (mode === "signup" && email.trim()) {
                const check = checkEmail(email);
                setEmailProblem(check.ok ? null : check);
              }
            }}
          />
          {emailProblem && mode === "signup" && (
            <div style={{ marginTop: 6, fontSize: 12.5, color: "#F59E0B", lineHeight: 1.5, fontFamily: "'Barlow', sans-serif" }}>
              ⚠️ {emailProblem.message}
              {emailProblem.suggestion && (
                <button
                  type="button"
                  onClick={() => {
                    setEmail(emailProblem.suggestion);
                    setEmailProblem(null);
                  }}
                  style={{ display: "block", marginTop: 6, background: "var(--n-1f1405)", border: "1px solid var(--n-5a3a0a)", borderRadius: 6, padding: "6px 10px", color: "#F59E0B", fontWeight: 800, fontSize: 12, cursor: "pointer" }}
                >
                  Use {emailProblem.suggestion}
                </button>
              )}
            </div>
          )}
        </div>

        {mode !== "reset" && (
          <div>
            <div style={label}>PASSWORD</div>
            <input
              style={input}
              type="password"
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              placeholder={mode === "signup" ? "8+ characters, mix it up" : "your password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") submit();
              }}
            />
            {mode === "signup" && <PasswordChecklist password={password} />}
          </div>
        )}
      </div>

      {error && (
        <div role="alert"
          style={{
            marginTop: 10,
            fontSize: 12.5,
            color: "var(--a-ef4444)",
            fontFamily: "'Barlow', sans-serif",
            lineHeight: 1.5,
          }}
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          style={{
            marginTop: 10,
            background: "rgba(16,185,129,0.1)",
            border: "1px solid #10B981",
            borderRadius: 8,
            padding: "10px 12px",
            fontSize: 12.5,
            color: "#10B981",
            fontFamily: "'Barlow', sans-serif",
            lineHeight: 1.5,
          }}
        >
          {notice}
        </div>
      )}

      <button
        className="action-btn"
        onClick={submit}
        disabled={!canSubmit || busy}
        style={{
          width: "100%",
          marginTop: 14,
          padding: "15px 0",
          background: canSubmit && !busy ? "#0080F0" : "var(--n-1e1e1e)",
          color: canSubmit && !busy ? "#fff" : "#555",
          border: "none",
          borderRadius: 10,
          fontSize: 14.5,
          fontWeight: 900,
          letterSpacing: 1.6,
          fontFamily: "'Barlow Condensed', sans-serif",
          boxShadow: canSubmit && !busy ? "0 4px 20px rgba(0, 128, 240,0.35)" : "none",
        }}
      >
        {busy
          ? "…"
          : mode === "signup"
          ? "CREATE ACCOUNT"
          : mode === "login"
          ? "LOG IN"
          : "SEND RESET LINK"}
      </button>

      {mode === "signup" && (
        <div
          style={{
            marginTop: 12,
            background: "var(--n-141414)",
            border: "1px solid var(--n-2a2a2a)",
            borderRadius: 8,
            padding: "10px 12px",
            fontSize: 12,
            color: "var(--n-aaaaaa)",
            lineHeight: 1.55,
            fontFamily: "'Barlow', sans-serif",
          }}
        >
          ✉️ <b style={{ color: "var(--n-dddddd)" }}>You'll need to confirm your email.</b> We'll email you a link right away and a
          reminder after a few days. Accounts that aren't confirmed within 7 days are deleted automatically. Until
          then you can browse and RSVP; chatting, posting and linkups unlock once you confirm.{" "}
          <button type="button" onClick={() => setShowWhy((v) => !v)} style={{ ...legalLink, color: "var(--a-3cabfd)" }}>
            {showWhy ? "Hide" : "Why?"}
          </button>
          {showWhy && <div style={{ marginTop: 6, color: "var(--n-888888)" }}>{CLEANUP_WHY}</div>}
        </div>
      )}

      {mode !== "reset" && (
        <div
          style={{
            marginTop: 10,
            fontSize: 11.5,
            color: "var(--n-666666)",
            textAlign: "center",
            lineHeight: 1.6,
            fontFamily: "'Barlow', sans-serif",
          }}
        >
          {mode === "signup" ? "New here? Next you'll read and agree to the " : "Read the "}
          <button type="button" onClick={() => setShowTerms(true)} style={legalLink}>
            Terms of Service
          </button>{" "}
          and{" "}
          <button type="button" onClick={() => setShowPrivacy(true)} style={legalLink}>
            Privacy Policy
          </button>
          {mode === "signup" ? ". You must be 18 or older." : "."}
        </div>
      )}

      <div style={{ marginTop: 10, textAlign: "center" }}>
        {mode === "login" && (
          <button
            onClick={() => {
              setMode("reset");
              setError("");
              setNotice("");
            }}
            style={{
              background: "none",
              border: "none",
              color: "var(--n-666666)",
              fontSize: 12,
              cursor: "pointer",
              fontFamily: "'Barlow', sans-serif",
            }}
          >
            Forgot password?
          </button>
        )}
        {mode === "reset" && (
          <button
            onClick={() => {
              setMode("login");
              setError("");
            }}
            style={{
              background: "none",
              border: "none",
              color: "var(--n-666666)",
              fontSize: 12,
              cursor: "pointer",
              fontFamily: "'Barlow', sans-serif",
            }}
          >
            ← Back to log in
          </button>
        )}
        {(mode === "login" || mode === "reset") && (
          <div>
            <button
              type="button"
              onClick={() => (setRecovering(true), setError(""), setNotice(""))}
              style={{ background: "none", border: "none", color: "var(--n-666666)", fontSize: 12, cursor: "pointer", fontFamily: "'Barlow', sans-serif", minHeight: 36 }}
            >
              Lost access to your email? Use your backup email
            </button>
          </div>
        )}
      </div>
      {showTerms && <TermsOfService readOnly onClose={() => setShowTerms(false)} />}
      {showPrivacy && <PrivacyPolicy onClose={() => setShowPrivacy(false)} />}
    </div>
  );
}

const legalLink = {
  background: "none",
  border: "none",
  padding: 0,
  color: "var(--n-999999)",
  textDecoration: "underline",
  cursor: "pointer",
  fontSize: "inherit",
  fontFamily: "'Barlow', sans-serif",
};
