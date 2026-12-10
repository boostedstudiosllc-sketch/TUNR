import { useEffect, useRef, useState } from "react";
import { loadStories, markSeen, storyPhotoUrl, storyViewers, deleteStory, reportStory, sendDm, postStory } from "../lib/social.js";
import { STORY_SECONDS, CAPTION_MAX, ago, stepStory } from "../lib/socialRules.js";
import { rubber, CLOSE_AT } from "./Sheet.jsx";
import { useFeature } from "../lib/features.js";

// Stories, full screen and always dark (like the games): tap the right side
// for the next one, the left for the one before, hold to pause, drag down to
// close. Replies go to the poster's messages. Posting: StoryComposer below.

const REDUCED = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export default function StoryViewer({ people, start = 0, me, onClose, onOpenPerson, onToast, onChanged }) {
  const [who, setWho] = useState(start); // which person in `people`
  const [stories, setStories] = useState(null);
  const [at, setAt] = useState(0); // which of their stories
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [held, setHeld] = useState(false);
  const [typing, setTyping] = useState(false);
  const [reply, setReply] = useState("");
  const repliesOn = useFeature("messages"); // replies go to messages; none when that's switched off
  const [sheet, setSheet] = useState(null); // "viewers" | "menu" | "report"
  const [sure, setSure] = useState(false); // the second tap on delete
  const [drag, setDrag] = useState(null);
  const [progress, setProgress] = useState(0);
  const down = useRef(null);
  const person = people[who];
  const story = stories?.[at];
  const mine = person?.user_id === me?.id;
  const paused = held || typing || !!sheet || !url;

  // Load this person's stories; start at the first one you haven't seen.
  useEffect(() => {
    let alive = true;
    setStories(null);
    setUrl("");
    setError("");
    loadStories(person.user_id)
      .then((list) => {
        if (!alive) return;
        if (!list.length) return next();
        setStories(list);
        const unseen = list.findIndex((s) => !s.seen);
        setAt(mine || unseen < 0 ? 0 : unseen);
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [who]);

  // The photo for the current story (private: a signed link), and mark it seen.
  useEffect(() => {
    if (!story) return;
    let alive = true;
    setUrl("");
    setError("");
    setProgress(0);
    storyPhotoUrl(story.photo_path)
      .then((u) => alive && setUrl(u))
      .catch((e) => alive && setError(e.message));
    if (!mine && !story.seen) markSeen(story.id).catch(() => {}); // quiet: a missed "seen" mark isn't worth interrupting the story
    // The next photo loads ahead.
    const after = stories[at + 1];
    if (after) storyPhotoUrl(after.photo_path).then((u) => (new Image().src = u)).catch(() => {}); // quiet: it loads normally when reached
    return () => {
      alive = false;
    };
  }, [story?.id]);

  // The bar along the top fills over STORY_SECONDS, then moves on.
  useEffect(() => {
    if (!story || paused) return;
    let raf;
    let last = performance.now();
    const tick = (t) => {
      const dt = (t - last) / 1000;
      last = t;
      setProgress((p) => {
        const v = p + dt / STORY_SECONDS;
        if (v >= 1) {
          queueMicrotask(() => go(1));
          return 1;
        }
        return v;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [story?.id, paused]);

  function next() {
    if (who + 1 < people.length) setWho(who + 1);
    else onClose();
  }
  function go(dir) {
    if (!stories) return;
    const r = stepStory(at, stories.length, dir > 0 ? Infinity : -Infinity, 1);
    if (r.index != null) setAt(r.index);
    else if (r.done === "next") next();
    else if (who > 0) setWho(who - 1);
    else setProgress(0);
  }

  // Taps, holds and the drag down to close.
  const press = {
    onPointerDown: (e) => {
      down.current = { x: e.clientX, y: e.clientY, t: Date.now(), w: e.currentTarget.clientWidth };
      setHeld(true);
    },
    onPointerMove: (e) => {
      if (!down.current) return;
      const dy = e.clientY - down.current.y;
      if (Math.abs(dy) > 8) setDrag(rubber(dy));
    },
    onPointerUp: (e) => {
      const d = down.current;
      down.current = null;
      setHeld(false);
      const dragged = drag;
      setDrag(null);
      if (!d) return;
      if (dragged > CLOSE_AT) return onClose();
      if (Math.abs(dragged || 0) > 8 || Date.now() - d.t > 350) return; // a hold or a drag, not a tap
      const r = stepStory(at, stories?.length || 0, e.clientX - e.currentTarget.getBoundingClientRect().left, d.w);
      if (r.index != null) setAt(r.index);
      else if (r.done === "next") next();
      else if (who > 0) setWho(who - 1);
      else setProgress(0);
    },
    onPointerCancel: () => {
      down.current = null;
      setHeld(false);
      setDrag(null);
    },
  };

  useEffect(() => {
    const onKey = (e) => {
      if (typing) return;
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  async function sendReply(e) {
    e.preventDefault();
    const text = reply.trim();
    if (!text) return;
    try {
      await sendDm(person.user_id, text, story.id);
      setReply("");
      setTyping(false);
      onToast?.(`Sent to @${person.username}`);
    } catch (err) {
      onToast?.(err.message, true);
    }
  }

  async function remove() {
    if (!sure) return setSure(true);
    setSure(false);
    try {
      await deleteStory(story);
      onToast?.("Story deleted");
      onChanged?.();
      setSheet(null);
      const left = stories.filter((s) => s.id !== story.id);
      if (!left.length) return next();
      setStories(left);
      setAt(Math.min(at, left.length - 1));
    } catch (err) {
      onToast?.(err.message, true);
    }
  }

  return (
    <div
      role="dialog"
      aria-label={`@${person?.username || "someone"}'s stories`}
      style={{ position: "fixed", inset: 0, zIndex: 600, background: "#000", color: "#fff", display: "flex", justifyContent: "center", fontFamily: "'Barlow', sans-serif" }}
    >
      <div
        style={{
          position: "relative",
          width: "100%",
          maxWidth: 480,
          height: "100%",
          display: "flex",
          flexDirection: "column",
          transform: drag ? `translateY(${Math.max(0, drag)}px) scale(${1 - Math.max(0, drag) / 2000})` : undefined,
          transition: drag == null ? "transform 0.25s ease" : "none",
        }}
      >
        {/* A dark band so the name and buttons show on a bright photo. */}
        <div aria-hidden="true" style={{ position: "absolute", left: 0, right: 0, top: 0, height: 130, zIndex: 1, pointerEvents: "none", background: "linear-gradient(180deg, rgba(0,0,0,0.55), transparent)" }} />
        {/* Progress bars, one per story. */}
        <div style={{ display: "flex", gap: 3, padding: "calc(8px + env(safe-area-inset-top)) 8px 0", position: "relative", zIndex: 2 }}>
          {(stories || [null]).map((s, i) => (
            <div key={s?.id || i} style={{ flex: 1, height: 3, borderRadius: 2, background: "rgba(255,255,255,0.35)", overflow: "hidden" }}>
              <div style={{ height: "100%", background: "#fff", width: `${i < at ? 100 : i === at ? progress * 100 : 0}%` }} />
            </div>
          ))}
        </div>

        {/* Who and when, close. */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 8px 0 12px", position: "relative", zIndex: 2 }}>
          <button
            onClick={() => (onClose(), onOpenPerson?.(person.user_id))}
            style={{ display: "flex", alignItems: "center", gap: 8, background: "none", border: "none", color: "#fff", padding: 0, cursor: "pointer", minWidth: 0, minHeight: 44, fontFamily: "inherit" }}
          >
            {person?.avatar_url ? (
              <img src={person.avatar_url} alt="" style={{ width: 32, height: 32, borderRadius: "50%", objectFit: "cover" }} />
            ) : (
              <span aria-hidden="true" style={{ width: 32, height: 32, borderRadius: "50%", background: "linear-gradient(135deg,#0080F0,#3CABFD)", display: "grid", placeItems: "center", fontWeight: 800 }}>
                {(person?.username || "?")[0].toUpperCase()}
              </span>
            )}
            <span style={{ fontWeight: 800, fontSize: 14.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{mine ? "Your story" : person?.username}</span>
            {story && <span style={{ fontSize: 13, color: "rgba(255,255,255,0.7)" }}>{ago(story.created_at)}</span>}
          </button>
          <span style={{ flex: 1 }} />
          {story && (
            <button onClick={() => setSheet("menu")} aria-label="More" style={iconBtn}>
              ⋯
            </button>
          )}
          <button onClick={onClose} aria-label="Close stories" style={iconBtn}>
            ✕
          </button>
        </div>

        {/* The photo. Taps and holds land here. */}
        <div {...press} style={{ position: "absolute", inset: 0, touchAction: "none", userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none" }}>
          {url && (
            <img
              key={story.id}
              src={url}
              alt={story.caption ? `Story: ${story.caption}` : `@${person.username}'s story`}
              draggable={false}
              style={{ width: "100%", height: "100%", objectFit: "contain", animation: REDUCED ? undefined : "fadeIn 0.25s ease" }}
            />
          )}
          {!url && !error && <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "rgba(255,255,255,0.7)" }}>Loading…</div>}
        </div>

        {error && (
          <div role="alert" style={{ position: "absolute", left: 16, right: 16, top: "40%", zIndex: 3, padding: 14, borderRadius: 12, background: "rgba(0,0,0,0.75)", textAlign: "center" }}>
            {error}
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <button onClick={onClose} style={{ ...pill, flex: 1, background: "rgba(255,255,255,0.14)" }}>
                CLOSE
              </button>
              {stories && (
                <button onClick={() => go(1)} style={{ ...pill, flex: 1, background: "#0080F0" }}>
                  NEXT ›
                </button>
              )}
            </div>
          </div>
        )}

        <div style={{ flex: 1 }} />

        {/* Caption, meet, then reply (theirs) or views (yours). */}
        {story && (
          <div style={{ position: "relative", zIndex: 2, padding: "0 12px calc(12px + env(safe-area-inset-bottom))", background: "linear-gradient(0deg, rgba(0,0,0,0.75), transparent)" }}>
            {story.caption && (
              <div style={{ fontSize: 16, fontWeight: 700, textAlign: "center", textShadow: "0 1px 8px rgba(0,0,0,0.8)", marginBottom: 8, overflowWrap: "anywhere" }}>{story.caption}</div>
            )}
            {story.event_title && <div style={{ textAlign: "center", fontSize: 13, color: "#BFDBFE", marginBottom: 8 }}>📍 {story.event_title}</div>}
            {mine ? (
              <button onClick={() => setSheet("viewers")} style={{ ...pill, background: "rgba(255,255,255,0.12)" }}>
                👁 {story.views ?? 0} {story.views === 1 ? "view" : "views"}
              </button>
            ) : !repliesOn ? null : (
              <form onSubmit={sendReply} style={{ display: "flex", gap: 8 }}>
                <input
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                  onFocus={() => setTyping(true)}
                  onBlur={() => !reply && setTyping(false)}
                  maxLength={1000}
                  aria-label={`Reply to @${person.username}`}
                  placeholder={`Reply to @${person.username}…`}
                  style={{ flex: 1, minWidth: 0, padding: "12px 16px", borderRadius: 999, border: "1px solid rgba(255,255,255,0.5)", background: "rgba(0,0,0,0.3)", color: "#fff", fontSize: 16, outline: "none" }}
                />
                {reply.trim() && (
                  <button type="submit" style={{ ...pill, background: "#0080F0" }}>
                    SEND
                  </button>
                )}
              </form>
            )}
          </div>
        )}

        {sheet && story && (
          <div onClick={() => (setSheet(null), setSure(false))} style={{ position: "absolute", inset: 0, zIndex: 5, background: "rgba(0,0,0,0.55)", display: "flex", alignItems: "flex-end" }}>
            <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxHeight: "70%", overflowY: "auto", background: "#141414", borderRadius: "16px 16px 0 0", padding: "16px 16px calc(20px + env(safe-area-inset-bottom))" }}>
              {sheet === "viewers" && <Viewers storyId={story.id} onOpenPerson={(id) => (onClose(), onOpenPerson?.(id))} />}
              {sheet === "menu" &&
                (mine ? (
                  <button onClick={remove} style={{ ...row, color: "#F87171", fontWeight: sure ? 800 : 400 }}>
                    {sure ? "🗑 Tap again to delete it for good" : "🗑 Delete this story"}
                  </button>
                ) : (
                  <button onClick={() => setSheet("report")} style={{ ...row, color: "#F87171" }}>
                    🚩 Report this story
                  </button>
                ))}
              {sheet === "report" && <Report storyId={story.id} onDone={(msg) => (setSheet(null), onToast?.(msg))} />}
              <button onClick={() => (setSheet(null), setSure(false))} style={{ ...row, color: "#bbb" }}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Viewers({ storyId, onOpenPerson }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    storyViewers(storyId)
      .then(setList)
      .catch((e) => setError(e.message));
  }, [storyId]);
  if (error) return <div role="alert" style={{ color: "#FCA5A5", padding: "8px 0" }}>{error}</div>;
  if (!list) return <div style={{ color: "#aaa", padding: "8px 0" }}>Loading…</div>;
  return (
    <div>
      <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 8 }}>👁 Seen by {list.length}</div>
      {!list.length && <div style={{ color: "#aaa", fontSize: 14 }}>Nobody yet. Only you can see this list.</div>}
      {list.map((v) => (
        <button key={v.user_id} onClick={() => onOpenPerson(v.user_id)} style={{ ...row, display: "flex", alignItems: "center", gap: 10 }}>
          {v.avatar_url ? <img src={v.avatar_url} alt="" style={{ width: 32, height: 32, borderRadius: "50%", objectFit: "cover" }} /> : <span aria-hidden="true" style={{ width: 32, height: 32, flexShrink: 0, borderRadius: "50%", background: "linear-gradient(135deg,#0080F0,#3CABFD)", display: "grid", placeItems: "center", fontWeight: 800, color: "#fff" }}>{(v.username || "?")[0].toUpperCase()}</span>}
          <span style={{ flex: 1, textAlign: "left" }}>@{v.username || "someone"}</span>
          <span style={{ color: "#888", fontSize: 12.5 }}>{ago(v.viewed_at)}</span>
        </button>
      ))}
    </div>
  );
}

const REASONS = ["Nudity or sexual content", "Harassment or bullying", "Spam or scam", "Violence or dangerous driving", "Someone's private info", "Something else"];
function Report({ storyId, onDone }) {
  const [error, setError] = useState("");
  const send = (reason) =>
    reportStory(storyId, reason)
      .then(() => onDone("Reported. Thanks, we'll take a look."))
      .catch((e) => setError(e.message));
  return (
    <div>
      <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 6 }}>Why are you reporting it?</div>
      <div style={{ color: "#aaa", fontSize: 13, marginBottom: 6 }}>They aren't told who reported it.</div>
      {REASONS.map((r) => (
        <button key={r} onClick={() => send(r)} style={row}>
          {r}
        </button>
      ))}
      {error && <div role="alert" style={{ color: "#FCA5A5", marginTop: 6 }}>{error}</div>}
    </div>
  );
}

// Add to your story: pick a photo, add a caption, share. The photo is
// re-saved on the phone first, so its location and camera details never
// leave it.
export function StoryComposer({ user, onClose, onPosted, onToast }) {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState("");
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pick = useRef(null);

  useEffect(() => {
    pick.current?.click();
  }, []);
  useEffect(() => {
    if (!file) return;
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  async function share() {
    setBusy(true);
    setError("");
    try {
      await postStory(user.id, file, caption.trim());
      onToast?.("Story posted");
      onPosted?.();
      onClose();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div role="dialog" aria-label="Post a story" style={{ position: "fixed", inset: 0, zIndex: 600, background: "#000", color: "#fff", display: "flex", justifyContent: "center", fontFamily: "'Barlow', sans-serif" }}>
      <div style={{ width: "100%", maxWidth: 480, display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", alignItems: "center", padding: "calc(10px + env(safe-area-inset-top)) 12px 8px" }}>
          <button onClick={onClose} aria-label="Cancel" style={iconBtn}>
            ✕
          </button>
          <div style={{ flex: 1, textAlign: "center", fontWeight: 900, fontSize: 17, fontFamily: "'Barlow Condensed', sans-serif", letterSpacing: 1 }}>POST A STORY</div>
          <span style={{ width: 44 }} />
        </div>
        <input ref={pick} type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && (setFile(e.target.files[0]), setError(""))} />
        <div style={{ flex: 1, position: "relative", display: "grid", placeItems: "center", overflow: "hidden" }}>
          {preview ? (
            <img src={preview} alt="Your story" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
          ) : (
            <button onClick={() => pick.current?.click()} style={{ ...pill, background: "rgba(255,255,255,0.12)", padding: "16px 24px" }}>
              📷 PICK A PHOTO
            </button>
          )}
        </div>
        <div style={{ padding: "10px 12px calc(14px + env(safe-area-inset-bottom))" }}>
          {error && <div role="alert" style={{ color: "#FCA5A5", fontSize: 14, marginBottom: 8 }}>{error}</div>}
          {preview && (
            <>
              <input
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                maxLength={CAPTION_MAX}
                aria-label="Caption"
                placeholder="Add a caption…"
                style={{ width: "100%", boxSizing: "border-box", padding: "12px 14px", borderRadius: 12, border: "1px solid rgba(255,255,255,0.3)", background: "rgba(255,255,255,0.08)", color: "#fff", fontSize: 16, outline: "none" }}
              />
              <div style={{ fontSize: 12.5, color: "#aaa", margin: "6px 2px 10px" }}>{caption.length > CAPTION_MAX - 30 && <b style={{ color: "#fff" }}>{CAPTION_MAX - caption.length} left · </b>}Shows for 24 hours. Location and camera details are removed from the photo.</div>
              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={() => pick.current?.click()} disabled={busy} style={{ ...pill, flex: 1, background: "rgba(255,255,255,0.12)" }}>
                  CHANGE
                </button>
                <button onClick={share} disabled={busy} style={{ ...pill, flex: 2, background: "linear-gradient(135deg,#0080F0,#7C3AED)", opacity: busy ? 0.6 : 1 }}>
                  {busy ? "SHARING…" : "POST STORY"}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const iconBtn = { width: 44, height: 44, borderRadius: "50%", border: "none", background: "transparent", color: "#fff", fontSize: 20, cursor: "pointer" };
const pill = { minHeight: 44, padding: "10px 18px", borderRadius: 999, border: "none", color: "#fff", fontSize: 15, fontWeight: 800, letterSpacing: 0.8, cursor: "pointer", fontFamily: "'Barlow Condensed', sans-serif" };
const row = { display: "block", width: "100%", minHeight: 44, padding: "10px 4px", background: "none", border: "none", borderBottom: "1px solid #222", color: "#eee", fontSize: 15, textAlign: "left", cursor: "pointer", fontFamily: "'Barlow', sans-serif" };
