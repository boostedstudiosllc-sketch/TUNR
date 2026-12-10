import { useEffect, useState } from "react";
import Sheet, { sheetTitle, muted, bigButton, quietButton } from "./Sheet.jsx";
import StoryViewer, { StoryComposer } from "./StoryViewer.jsx";
import { loadTray, loadPersonSocial, setNote, clearNote, reportNote } from "../lib/social.js";
import { NOTE_MAX } from "../lib/socialRules.js";
import LoadError from "./LoadError.jsx";
import { useFlags } from "../lib/features.js";

// Instagram-style notes and stories (161): the ring round a photo when
// there's a story, the little note bubble above it, the row of circles at
// the top of Discover, and the note editor. The stories themselves:
// StoryViewer.jsx.

const UNSEEN = "conic-gradient(from 210deg, #0080F0, #7C3AED, #EC4899, #F97316, #0080F0)";

// A photo with a story ring (unseen: colour; seen: grey) and a note above.
// `reserve`: keep the note's space even without one, so a row lines up.
// `wide`: on a profile the note gets two lines and more room.
export function StoryRing({ size = 64, state = null, note, onNote, noteLabel, onClick, label, reserve = false, wide = false, children }) {
  const pad = state ? 3 : 0;
  const top = wide ? 36 : 22;
  return (
    <div style={{ position: "relative", flexShrink: 0, paddingTop: note !== undefined || reserve ? top : 0 }}>
      {note !== undefined && <NoteBubble text={note} onClick={onNote} label={noteLabel} max={wide ? 170 : 76} lines={wide ? 2 : 1} />}
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        disabled={!onClick}
        style={{
          display: "block",
          padding: pad,
          borderRadius: "50%",
          border: "none",
          background: state === "unseen" ? UNSEEN : state === "seen" ? "var(--n-3a3a3a)" : "transparent",
          cursor: onClick ? "pointer" : "default",
        }}
      >
        <span style={{ display: "block", padding: state ? 2 : 0, borderRadius: "50%", background: "var(--n-0a0a0a)" }}>{children}</span>
      </button>
    </div>
  );
}

// The note bubble. Empty and yours: "Note…" to add one.
export function NoteBubble({ text, onClick, label, max = 110, lines = 1 }) {
  if (!text && !onClick) return null;
  const Tag = onClick ? "button" : "div";
  const clamp = lines > 1 && text;
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      aria-label={label || (onClick ? (text ? `Your note: ${text}. Change it` : "Add a note") : `Note: ${text}`)}
      style={{
        position: "absolute",
        top: 0,
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 1,
        maxWidth: max,
        padding: "4px 9px",
        borderRadius: 12,
        background: "var(--n-1f1f1f)",
        border: "1px solid var(--n-2e2e2e)",
        color: text ? "var(--n-f0f0f0)" : "var(--n-888888)",
        fontSize: 11.5,
        lineHeight: 1.25,
        fontWeight: 600,
        fontFamily: "'Barlow', sans-serif",
        textAlign: "center",
        overflow: "hidden",
        textOverflow: "ellipsis",
        ...(clamp
          ? { display: "-webkit-box", WebkitLineClamp: lines, WebkitBoxOrient: "vertical", whiteSpace: "normal", width: "max-content", overflowWrap: "anywhere" }
          : { whiteSpace: "nowrap" }),
        boxShadow: "0 4px 12px rgba(0,0,0,0.25)",
        cursor: onClick ? "pointer" : "default",
      }}
    >
      {text || "Note…"}
    </Tag>
  );
}

// The row of circles at the top of Discover: you first (add a story or a
// note), then people with stories, unseen first.
export function StoryTray({ user, onToast, onOpenPerson, refresh = 0 }) {
  const [tray, setTray] = useState(null);
  const [error, setError] = useState("");
  const [viewing, setViewing] = useState(null); // index into the people with stories
  const [composing, setComposing] = useState(false);
  const [noting, setNoting] = useState(false);
  const [mineMenu, setMineMenu] = useState(false);
  const [tick, setTick] = useState(0);
  // Stories and notes each have their own switch (Settings → Admin → Features).
  const flags = useFlags();
  const flicksOn = flags.stories !== false;
  const notesOn = flags.notes !== false;

  useEffect(() => {
    if (!user) return;
    loadTray()
      .then((t) => (setTray(t), setError("")))
      .catch((e) => setError(e.message));
  }, [user?.id, refresh, tick]);

  if (!user) return null;
  if (error) return <div style={{ padding: "0 20px 12px" }}><LoadError message={error} onRetry={() => setTick((t) => t + 1)} /></div>;
  if (!tray) return <div style={{ height: 104 }} aria-hidden="true" />;

  const me = tray.find((t) => t.is_me) || { user_id: user.id, stories: 0, note: null };
  const withStories = tray.filter((t) => t.stories > 0);
  const others = tray.filter((t) => !t.is_me);
  const reload = () => setTick((t) => t + 1);
  const open = (t) => setViewing(withStories.findIndex((s) => s.user_id === t.user_id));

  return (
    <>
      <div role="list" aria-label="Stories" style={{ display: "flex", gap: 14, overflowX: "auto", padding: "2px 20px 12px", scrollbarWidth: "none" }}>
        <div role="listitem" style={cell}>
          <div style={{ position: "relative" }}>
            <StoryRing
              size={62}
              state={flicksOn && me.stories ? "seen" : null}
              note={notesOn ? me.note || "" : undefined}
              onNote={notesOn ? () => setNoting(true) : undefined}
              onClick={() => (!flicksOn ? setNoting(true) : me.stories ? setMineMenu(true) : setComposing(true))}
              label={!flicksOn ? "Your note" : me.stories ? "Your stories" : "Post a story"}
            >
              <Face url={me.avatar_url} name={me.username || "you"} size={62} />
            </StoryRing>
            {flicksOn && <button
              type="button"
              onClick={() => setComposing(true)}
              aria-label="Post a story"
              style={{ position: "absolute", right: -2, bottom: -2, width: 24, height: 24, borderRadius: "50%", background: "#0080F0", color: "#fff", border: "2px solid var(--n-0a0a0a)", fontSize: 16, fontWeight: 900, lineHeight: "18px", padding: 0, cursor: "pointer" }}
            >
              +
            </button>}
          </div>
          <span style={name}>{flicksOn ? "Your story" : "Your note"}</span>
        </div>
        {others.map((t) => (
          <div role="listitem" key={t.user_id} style={cell}>
            <StoryRing
              size={62}
              state={flicksOn && t.stories ? (t.unseen ? "unseen" : "seen") : null}
              note={notesOn ? t.note || undefined : undefined}
              reserve={notesOn}
              onClick={() => (flicksOn && t.stories ? open(t) : onOpenPerson?.(t.user_id))}
              label={flicksOn && t.stories ? `@${t.username}'s stories${t.unseen ? ", new" : ""}` : `@${t.username}'s profile`}
            >
              <Face url={t.avatar_url} name={t.username} size={62} />
            </StoryRing>
            <span style={{ ...name, color: t.unseen ? "var(--n-f0f0f0)" : "var(--n-888888)" }}>{t.username}</span>
          </div>
        ))}
        {!others.length && (
          <div style={{ ...muted, alignSelf: "center", maxWidth: 190, fontSize: 12.5 }}>Follow people to see their {!flicksOn ? "notes" : !notesOn ? "flicks" : "stories and notes"} here.</div>
        )}
      </div>

      {mineMenu && (
        <Sheet onClose={() => setMineMenu(false)} label="Your stories" portal>
          <div style={sheetTitle}>YOUR STORIES</div>
          <button onClick={() => (setMineMenu(false), open(me))} style={{ ...bigButton, marginTop: 14 }}>
            👁 VIEW YOUR STORIES
          </button>
          <button onClick={() => (setMineMenu(false), setComposing(true))} style={{ ...quietButton, marginTop: 8 }}>
            ➕ ADD ANOTHER
          </button>
        </Sheet>
      )}
      {viewing != null && viewing >= 0 && (
        <StoryViewer
          people={withStories}
          start={viewing}
          me={user}
          onClose={() => (setViewing(null), reload())}
          onOpenPerson={onOpenPerson}
          onToast={onToast}
          onChanged={reload}
        />
      )}
      {composing && <StoryComposer user={user} onClose={() => setComposing(false)} onPosted={reload} onToast={onToast} />}
      {noting && <NoteEditor user={user} current={me.note} onClose={() => setNoting(false)} onSaved={reload} onToast={onToast} />}
    </>
  );
}

// Your note: up to 60 characters, gone after 24 hours.
export function NoteEditor({ user, current, onClose, onSaved, onToast, zIndex }) {
  const [text, setText] = useState(current || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(fn, done) {
    setBusy(true);
    setError("");
    try {
      await fn();
      onToast?.(done);
      onSaved?.();
      onClose();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet onClose={onClose} label="Your note" portal zIndex={zIndex}>
      <div style={sheetTitle}>📝 YOUR NOTE</div>
      <div style={{ ...muted, marginTop: 4 }}>Shows above your photo for 24 hours. Who sees it: Settings → Notes, stories & messages.</div>
      <div style={{ position: "relative", marginTop: 12 }}>
        <input
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, NOTE_MAX))}
          maxLength={NOTE_MAX}
          autoFocus
          aria-label="Your note"
          placeholder="What's on your mind? Where are you pulling up?"
          style={{ width: "100%", boxSizing: "border-box", padding: "13px 52px 13px 14px", borderRadius: 12, border: "1px solid var(--n-2a2a2a)", background: "var(--n-161616)", color: "var(--n-f0f0f0)", fontSize: 16, fontFamily: "'Barlow', sans-serif", outline: "none" }}
        />
        <span style={{ position: "absolute", right: 12, top: 14, fontSize: 12, color: "var(--n-777777)" }}>{NOTE_MAX - text.length}</span>
      </div>
      {error && <div role="alert" style={{ color: "var(--a-f87171)", fontSize: 13, fontWeight: 700, marginTop: 8 }}>{error}</div>}
      <button disabled={busy || !text.trim()} onClick={() => run(() => setNote(text.trim()), "Note shared")} style={{ ...bigButton, marginTop: 12, opacity: busy || !text.trim() ? 0.55 : 1 }}>
        {busy ? "SHARING…" : "SHARE NOTE"}
      </button>
      {current && (
        <button disabled={busy} onClick={() => run(() => clearNote(user.id), "Note taken down")} style={{ ...quietButton, marginTop: 8 }}>
          TAKE IT DOWN
        </button>
      )}
    </Sheet>
  );
}

// On someone's profile: their photo with the story ring and note. Yours too
// (tap the note to change it). `onSocial` hands the parent what came back
// (note, stories, whether you can message them).
export function ProfilePhoto({ personId, user, username, avatar, size = 64, onToast, onOpenPerson, onSocial, refresh = 0 }) {
  const [s, setS] = useState(null);
  const [viewing, setViewing] = useState(false);
  const [noting, setNoting] = useState(false);
  const [composing, setComposing] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [tick, setTick] = useState(0);
  const mine = user?.id === personId;
  const flags = useFlags();
  const flicksOn = flags.stories !== false;
  const notesOn = flags.notes !== false;

  useEffect(() => {
    if (!user || !personId) return;
    loadPersonSocial(personId)
      .then((r) => (setS(r), onSocial?.(r)))
      .catch((e) => onToast?.(e.message, true));
  }, [personId, user?.id, refresh, tick]);

  const reload = () => setTick((t) => t + 1);
  const state = flicksOn && s?.stories ? (s.unseen || mine ? (mine ? "seen" : "unseen") : "seen") : null;
  return (
    <>
      <StoryRing
        size={size}
        state={state}
        note={!notesOn ? undefined : mine ? s?.note || "" : s?.note || undefined}
        wide
        onNote={!notesOn ? undefined : mine ? () => setNoting(true) : s?.note ? () => setReporting(true) : undefined}
        noteLabel={notesOn && !mine && s?.note ? `@${username}'s note: ${s.note}` : undefined}
        onClick={!flicksOn ? undefined : s?.stories ? () => setViewing(true) : mine && user ? () => setComposing(true) : undefined}
        label={!flicksOn ? undefined : s?.stories ? `@${username}'s stories` : mine ? "Post a story" : undefined}
      >
        {avatar}
      </StoryRing>
      {viewing && (
        <StoryViewer
          people={[{ user_id: personId, username, avatar_url: null }]}
          me={user}
          onClose={() => (setViewing(false), reload())}
          onOpenPerson={onOpenPerson}
          onToast={onToast}
          onChanged={reload}
        />
      )}
      {noting && <NoteEditor user={user} current={s?.note} onClose={() => setNoting(false)} onSaved={reload} onToast={onToast} zIndex={320} />}
      {composing && <StoryComposer user={user} onClose={() => setComposing(false)} onPosted={reload} onToast={onToast} />}
      {reporting && (
        <Sheet onClose={() => setReporting(false)} label="Their note" portal zIndex={320}>
          <div style={sheetTitle}>@{username}'s NOTE</div>
          <div style={{ fontSize: 17, marginTop: 10, fontFamily: "'Barlow', sans-serif", overflowWrap: "anywhere" }}>“{s?.note}”</div>
          <button
            onClick={() =>
              reportNote(personId, "Reported note")
                .then(() => (setReporting(false), onToast?.("Reported. Thanks, we'll take a look.")))
                .catch((e) => onToast?.(e.message, true))
            }
            style={{ ...quietButton, marginTop: 14, color: "var(--a-f87171)" }}
          >
            🚩 REPORT THIS NOTE
          </button>
        </Sheet>
      )}
    </>
  );
}

function Face({ url, name: who, size }) {
  if (url) return <img src={url} alt="" style={{ display: "block", width: size, height: size, borderRadius: "50%", objectFit: "cover", background: "var(--n-1a1a1a)" }} />;
  return (
    <span aria-hidden="true" style={{ display: "grid", placeItems: "center", width: size, height: size, borderRadius: "50%", background: "linear-gradient(135deg, #0080F0, #3CABFD)", color: "#fff", fontWeight: 900, fontSize: size * 0.4, fontFamily: "'Barlow Condensed', sans-serif" }}>
      {(who || "?")[0].toUpperCase()}
    </span>
  );
}

const cell = { display: "flex", flexDirection: "column", alignItems: "center", gap: 4, flexShrink: 0, width: 76 };
const name = { fontSize: 11.5, maxWidth: 76, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "var(--n-bbbbbb)", fontFamily: "'Barlow', sans-serif" };
