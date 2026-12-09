import { useEffect, useRef, useState } from "react";
import {
  loadInbox,
  loadUnread,
  loadThread,
  threadWith,
  canMessage,
  sendDm,
  markRead,
  acceptRequest,
  declineRequest,
  clearChat,
  unsend,
  reportDm,
  watchThread,
  storyPhotoUrl,
} from "../lib/social.js";
import { DM_MAX, ago, chatTime, messageHint, seenLine, REQUEST_LIMIT } from "../lib/socialRules.js";
import { blockUser } from "../lib/store.js";
import LoadError from "./LoadError.jsx";

// Direct messages (161), Instagram style: Chats and Requests. People you
// follow land in your chats; everyone else waits in Requests until you
// answer (Settings → Notes, stories & messages changes that).

// The ✉ in the top bar, with a dot for unread chats and requests.
export function MessagesButton({ user, onOpen, refresh = 0 }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!user) return;
    let alive = true;
    const check = () =>
      loadUnread()
        .then((u) => alive && setN((u?.chats || 0) + (u?.requests || 0)))
        .catch(() => {}); // quiet: the badge is a hint; opening Messages shows any real error
    check();
    const t = setInterval(() => document.visibilityState === "visible" && check(), 60000);
    window.addEventListener("focus", check);
    return () => {
      alive = false;
      clearInterval(t);
      window.removeEventListener("focus", check);
    };
  }, [user?.id, refresh]);
  if (!user) return null;
  return (
    <button
      type="button"
      className="action-btn"
      onClick={onOpen}
      aria-label={n ? `Messages, ${n} new` : "Messages"}
      style={{ position: "relative", width: 34, height: 34, borderRadius: "50%", background: "var(--n-161616)", border: "1px solid var(--n-2a2a2a)", color: "var(--n-dddddd)", fontSize: 16, padding: 0, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}
    >
      <span aria-hidden="true">✉️</span>
      {n > 0 && (
        <span aria-hidden="true" style={{ position: "absolute", top: -3, right: -3, minWidth: 16, height: 16, padding: "0 4px", borderRadius: 8, background: "#EF4444", color: "#fff", fontSize: 10, fontWeight: 900, lineHeight: "16px", border: "2px solid var(--n-0a0a0a)" }}>
          {n > 9 ? "9+" : n}
        </span>
      )}
    </button>
  );
}

// The whole Messages screen. `start`: { to: userId } to open a chat with
// someone, { thread: id }, or { requests: true }.
export default function Messages({ user, start, onClose, onOpenPerson, onToast, onChanged }) {
  const [view, setView] = useState(start?.requests ? "requests" : "chats");
  const [chat, setChat] = useState(start?.thread ? { thread: start.thread } : start?.to ? { to: start.to, username: start.username, avatar: start.avatar } : null);
  const [list, setList] = useState(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (chat) return;
    loadInbox()
      .then((l) => (setList(l), setError("")))
      .catch((e) => setError(e.message));
  }, [chat, tick]);

  const requests = (list || []).filter((t) => t.is_request);
  const chats = (list || []).filter((t) => !t.is_request);
  const shown = view === "requests" ? requests : chats;

  return (
    <div role="dialog" aria-label="Messages" style={{ position: "fixed", inset: 0, zIndex: 420, background: "var(--n-0a0a0a)", color: "var(--n-f0f0f0)", display: "flex", justifyContent: "center", fontFamily: "'Barlow', sans-serif", animation: "fadeIn 0.2s ease" }}>
      <div style={{ width: "100%", maxWidth: 560, display: "flex", flexDirection: "column", height: "100%" }}>
        {chat ? (
          <Chat
            user={user}
            chat={chat}
            onBack={() => (setChat(null), setTick((t) => t + 1), onChanged?.())}
            onOpenPerson={onOpenPerson}
            onToast={onToast}
          />
        ) : (
          <>
            <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "calc(10px + env(safe-area-inset-top)) 12px 8px" }}>
              <button onClick={onClose} aria-label="Close messages" style={iconBtn}>
                ←
              </button>
              <div style={{ flex: 1, fontSize: 24, fontWeight: 900, fontFamily: "'Barlow Condensed', sans-serif", letterSpacing: 0.5 }}>MESSAGES</div>
            </div>
            <div role="tablist" style={{ display: "flex", borderBottom: "1px solid var(--n-1e1e1e)" }}>
              {[
                ["chats", "Chats"],
                ["requests", `Requests${requests.length ? ` (${requests.length})` : ""}`],
              ].map(([id, label]) => (
                <button key={id} role="tab" aria-selected={view === id} onClick={() => setView(id)} style={{ flex: 1, minHeight: 44, background: "none", border: "none", borderBottom: `2px solid ${view === id ? "var(--n-f0f0f0)" : "transparent"}`, color: view === id ? "var(--n-f0f0f0)" : "var(--n-777777)", fontWeight: 800, fontSize: 14.5, cursor: "pointer", fontFamily: "'Barlow', sans-serif" }}>
                  {label}
                </button>
              ))}
            </div>
            <div style={{ flex: 1, overflowY: "auto", overscrollBehavior: "contain" }}>
              {error && (
                <div style={{ padding: 16 }}>
                  <LoadError message={error} onRetry={() => setTick((t) => t + 1)} />
                </div>
              )}
              {!error && !list && <div style={{ padding: 20, color: "var(--n-777777)" }}>Loading…</div>}
              {list && !shown.length && (
                <div style={{ padding: "40px 24px", textAlign: "center", color: "var(--n-888888)", fontSize: 14, lineHeight: 1.5 }}>
                  {view === "requests"
                    ? "No requests. Messages from people you don't follow wait here until you answer."
                    : "No chats yet. Open someone's profile and tap MESSAGE, or reply to a flick."}
                </div>
              )}
              {view === "requests" && requests.length > 0 && (
                <div style={{ padding: "10px 16px 4px", fontSize: 12.5, color: "var(--n-888888)" }}>They won't know you've seen it until you answer or accept.</div>
              )}
              {shown.map((t) => (
                <button
                  key={t.thread_id}
                  onClick={() => setChat({ thread: t.thread_id })}
                  style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", padding: "10px 16px", background: "none", border: "none", color: "inherit", textAlign: "left", cursor: "pointer", minHeight: 64, fontFamily: "'Barlow', sans-serif" }}
                >
                  <Face url={t.other_avatar} name={t.other_username} size={50} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: "block", fontWeight: t.unread ? 800 : 600, fontSize: 15 }}>{t.other_username || "someone"}</span>
                    <span style={{ display: "flex", gap: 4, fontSize: 13.5, color: t.unread ? "var(--n-f0f0f0)" : "var(--n-888888)", fontWeight: t.unread ? 700 : 400 }}>
                      <span style={{ minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {t.pending ? "Request sent · " : t.last_from_me ? "You: " : ""}
                        {t.last_body}
                      </span>
                      <span style={{ flexShrink: 0 }}>· {ago(t.last_at)}</span>
                    </span>
                  </span>
                  {t.unread && <span aria-label="unread" style={{ width: 9, height: 9, borderRadius: "50%", background: "#0080F0", flexShrink: 0 }} />}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// One chat.
function Chat({ user, chat, onBack, onOpenPerson, onToast }) {
  const [threadId, setThreadId] = useState(chat.thread || null);
  const [data, setData] = useState(null);
  const [other, setOther] = useState(null); // when starting a new chat: { id, where }
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(null); // a message
  const [tick, setTick] = useState(0);
  const bottom = useRef(null);
  const box = useRef(null);

  // A chat with someone: find the existing one, or get ready for the first message.
  useEffect(() => {
    if (threadId || !chat.to) return;
    Promise.all([threadWith(chat.to), canMessage(chat.to)])
      .then(([id, where]) => (id ? setThreadId(id) : setOther({ id: chat.to, where })))
      .catch((e) => setError(e.message));
  }, [chat.to]);

  useEffect(() => {
    if (!threadId) return;
    let alive = true;
    const load = () =>
      loadThread(threadId)
        .then((d) => {
          if (!alive) return;
          setData(d);
          setError("");
          if (!d.is_request) markRead(threadId).catch(() => {}); // quiet: a missed read mark only leaves a dot behind
        })
        .catch((e) => alive && setError(e.message));
    load();
    const stop = watchThread(threadId, load);
    return () => {
      alive = false;
      stop();
    };
  }, [threadId, tick]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [data?.messages?.length]);

  const who = data?.other || (other && { id: other.id, username: chat.username || null, avatar_url: chat.avatar || null });
  const where = other?.where;
  const blockedNote = data?.blocked ? "You can't message each other." : where === "not_accepting" ? messageHint("not_accepting") : "";

  async function send(e) {
    e.preventDefault();
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    try {
      const r = await sendDm(who.id, body);
      setText("");
      if (box.current) box.current.style.height = "";
      if (!threadId) setThreadId(r.thread);
      else setTick((t) => t + 1);
    } catch (err) {
      onToast?.(err.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function run(fn, done, after) {
    try {
      await fn();
      if (done) onToast?.(done);
      after?.();
    } catch (err) {
      onToast?.(err.message, true);
    }
  }

  const msgs = data?.messages || [];
  const seen = seenLine(msgs, user.id, data?.other_read_at);
  const mineCount = msgs.filter((m) => m.sender_id === user.id).length;
  const waiting = !!data?.pending && mineCount >= REQUEST_LIMIT;

  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "calc(8px + env(safe-area-inset-top)) 12px 8px", borderBottom: "1px solid var(--n-1e1e1e)" }}>
        <button onClick={onBack} aria-label="Back to messages" style={iconBtn}>
          ←
        </button>
        {who && (
          <button onClick={() => onOpenPerson?.(who.id)} style={{ display: "flex", alignItems: "center", gap: 10, background: "none", border: "none", color: "inherit", padding: 0, cursor: "pointer", minHeight: 44, minWidth: 0, fontFamily: "'Barlow', sans-serif" }}>
            <Face url={who.avatar_url} name={who.username || "?"} size={34} />
            <span style={{ fontWeight: 800, fontSize: 16, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{who.username ? `@${who.username}` : "New message"}</span>
          </button>
        )}
      </div>

      <div style={{ flex: 1, overflowY: "auto", overscrollBehavior: "contain", padding: "12px 12px 4px" }}>
        {error && <LoadError message={error} onRetry={() => (setError(""), setTick((t) => t + 1))} />}
        {!error && threadId && !data && <div style={{ color: "var(--n-777777)" }}>Loading…</div>}
        {!threadId && other && (
          <div style={{ textAlign: "center", color: "var(--n-888888)", fontSize: 13.5, padding: "30px 16px", lineHeight: 1.5 }}>
            {where === "not_accepting" ? messageHint("not_accepting") : `Say hi. ${messageHint(where)}`}
          </div>
        )}
        {msgs.map((m, i) => {
          const mine = m.sender_id === user.id;
          const gap = i > 0 && Date.parse(m.created_at) - Date.parse(msgs[i - 1].created_at) > 30 * 60 * 1000;
          return (
            <div key={m.id}>
              {(i === 0 || gap) && <div style={{ textAlign: "center", fontSize: 11.5, color: "var(--n-777777)", margin: "10px 0 6px" }}>{chatTime(m.created_at)}</div>}
              {m.story_id !== null && m.story_id !== undefined && <StoryReplyTag photo={m.story_photo} mine={mine} />}
              <div style={{ display: "flex", justifyContent: mine ? "flex-end" : "flex-start", marginBottom: 4 }}>
                <button
                  onClick={() => !m.removed && setMenu(m)}
                  disabled={m.removed}
                  aria-label={m.removed ? m.body : `${mine ? "You" : data?.other?.username || "They"}: ${m.body}. Options`}
                  style={{
                    maxWidth: "78%",
                    padding: "9px 13px",
                    borderRadius: 18,
                    border: "none",
                    background: m.removed ? "transparent" : mine ? "#0080F0" : "var(--n-1f1f1f)",
                    outline: m.removed ? "1px solid var(--n-2a2a2a)" : "none",
                    color: m.removed ? "var(--n-777777)" : mine ? "#fff" : "var(--n-f0f0f0)",
                    fontSize: 15,
                    lineHeight: 1.35,
                    textAlign: "left",
                    whiteSpace: "pre-wrap",
                    overflowWrap: "anywhere",
                    fontStyle: m.removed ? "italic" : "normal",
                    cursor: m.removed ? "default" : "pointer",
                    fontFamily: "'Barlow', sans-serif",
                  }}
                >
                  {m.body}
                </button>
              </div>
            </div>
          );
        })}
        {seen && <div style={{ textAlign: "right", fontSize: 11.5, color: "var(--n-777777)", marginTop: 2 }}>{seen}</div>}
        <div ref={bottom} />
      </div>

      {data?.is_request && !data.blocked ? (
        <div style={{ padding: "12px 16px calc(14px + env(safe-area-inset-bottom))", borderTop: "1px solid var(--n-1e1e1e)" }}>
          <div style={{ fontSize: 13.5, color: "var(--n-aaaaaa)", marginBottom: 10, lineHeight: 1.45 }}>
            <b style={{ color: "var(--n-f0f0f0)" }}>@{data.other?.username}</b> wants to message you. Accept to reply and let them see when you've read their messages.
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => run(() => blockUser(user.id, data.other.id), `Blocked @${data.other?.username}`, onBack)} style={{ ...choice, color: "var(--a-f87171)" }}>
              BLOCK
            </button>
            <button onClick={() => run(() => declineRequest(threadId), "Request deleted", onBack)} style={{ ...choice, color: "var(--a-f87171)" }}>
              DELETE
            </button>
            <button onClick={() => run(() => acceptRequest(threadId), null, () => setTick((t) => t + 1))} style={{ ...choice, background: "#0080F0", color: "#fff", border: "none" }}>
              ACCEPT
            </button>
          </div>
        </div>
      ) : blockedNote ? (
        <div style={{ padding: "14px 16px calc(14px + env(safe-area-inset-bottom))", textAlign: "center", color: "var(--n-888888)", fontSize: 13.5, borderTop: "1px solid var(--n-1e1e1e)" }}>{blockedNote}</div>
      ) : (
        (data || other) && (
          <div style={{ borderTop: "1px solid var(--n-1e1e1e)", padding: "8px 12px calc(10px + env(safe-area-inset-bottom))" }}>
            {data?.pending && (
              <div style={{ fontSize: 12.5, color: "var(--n-888888)", marginBottom: 6 }}>
                Request sent. They'll see it in their requests{mineCount >= REQUEST_LIMIT ? ". Wait for them to accept before sending more." : "."}
              </div>
            )}
            <form onSubmit={send} style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
              <textarea
                ref={box}
                value={text}
                disabled={waiting}
                onChange={(e) => {
                  setText(e.target.value);
                  // Grow with the message, up to the 120px cap.
                  e.target.style.height = "auto";
                  e.target.style.height = `${Math.min(120, e.target.scrollHeight + 2)}px`;
                }}
                onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && window.matchMedia?.("(pointer: fine)").matches && send(e)}
                maxLength={DM_MAX}
                rows={1}
                aria-label="Message"
                placeholder={waiting ? "Waiting for them to accept…" : "Message…"}
                style={{ flex: 1, minWidth: 0, resize: "none", maxHeight: 120, padding: "11px 16px", borderRadius: 22, border: "1px solid var(--n-2a2a2a)", background: "var(--n-161616)", color: "var(--n-f0f0f0)", fontSize: 16, fontFamily: "'Barlow', sans-serif", outline: "none" }}
              />
              <button type="submit" disabled={busy || waiting || !text.trim()} style={{ minHeight: 44, padding: "0 16px", borderRadius: 22, border: "none", background: text.trim() ? "#0080F0" : "var(--n-1a1a1a)", color: text.trim() ? "#fff" : "var(--n-666666)", fontWeight: 900, fontSize: 15, letterSpacing: 0.8, cursor: "pointer", fontFamily: "'Barlow Condensed', sans-serif" }}>
                {busy ? "…" : "SEND"}
              </button>
            </form>
          </div>
        )
      )}

      {menu && (
        <div onClick={() => setMenu(null)} style={{ position: "fixed", inset: 0, zIndex: 430, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 560, background: "var(--n-0f0f0f)", borderRadius: "16px 16px 0 0", padding: "14px 16px calc(18px + env(safe-area-inset-bottom))" }}>
            <div style={{ fontSize: 13, color: "var(--n-888888)", marginBottom: 8, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>“{menu.body}”</div>
            <button
              onClick={() => navigator.clipboard?.writeText(menu.body).then(() => onToast?.("Copied"), (e) => onToast?.(`Couldn't copy. (${e?.message || "not allowed"})`, true)).finally(() => setMenu(null))}
              style={row}
            >
              Copy
            </button>
            {menu.sender_id === user.id ? (
              <button onClick={() => run(() => unsend(menu.id), "Unsent", () => (setMenu(null), setTick((t) => t + 1)))} style={{ ...row, color: "var(--a-f87171)" }}>
                Unsend
              </button>
            ) : (
              <>
                <button onClick={() => run(() => reportDm(menu.id, "Reported message"), "Reported. Thanks, we'll take a look.", () => setMenu(null))} style={{ ...row, color: "var(--a-f87171)" }}>
                  Report
                </button>
                <button onClick={() => run(() => blockUser(user.id, menu.sender_id), "Blocked", () => (setMenu(null), onBack()))} style={{ ...row, color: "var(--a-f87171)" }}>
                  Block @{data?.other?.username}
                </button>
              </>
            )}
            {threadId && (
              <button onClick={() => run(() => clearChat(threadId), "Chat deleted for you", () => (setMenu(null), onBack()))} style={{ ...row, color: "var(--a-f87171)" }}>
                Delete chat (for you)
              </button>
            )}
            <button onClick={() => setMenu(null)} style={{ ...row, color: "var(--n-888888)", borderBottom: "none" }}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </>
  );
}

// "Replied to their story" with the photo while it's still up.
function StoryReplyTag({ photo, mine }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (photo) storyPhotoUrl(photo).then(setUrl).catch(() => setUrl("")); // quiet: the line still says it was a story reply
  }, [photo]);
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: mine ? "flex-end" : "flex-start", margin: "6px 0 2px" }}>
      <span style={{ fontSize: 11.5, color: "var(--n-888888)" }}>{mine ? "You replied to their flick" : "Replied to your flick"}</span>
      {url ? (
        <img src={url} alt="The flick" style={{ width: 70, height: 110, objectFit: "cover", borderRadius: 10, marginTop: 4, opacity: 0.85 }} />
      ) : (
        <span style={{ fontSize: 11.5, color: "var(--n-666666)" }}>(flick no longer up)</span>
      )}
    </div>
  );
}

function Face({ url, name, size }) {
  if (url) return <img src={url} alt="" style={{ width: size, height: size, borderRadius: "50%", objectFit: "cover", flexShrink: 0, background: "var(--n-1a1a1a)" }} />;
  return (
    <span aria-hidden="true" style={{ display: "grid", placeItems: "center", width: size, height: size, borderRadius: "50%", flexShrink: 0, background: "linear-gradient(135deg, #0080F0, #3CABFD)", color: "#fff", fontWeight: 900, fontSize: size * 0.4, fontFamily: "'Barlow Condensed', sans-serif" }}>
      {(name || "?")[0].toUpperCase()}
    </span>
  );
}

const iconBtn = { width: 44, height: 44, borderRadius: "50%", border: "none", background: "transparent", color: "var(--n-f0f0f0)", fontSize: 20, cursor: "pointer", flexShrink: 0 };
const choice = { flex: 1, minHeight: 44, borderRadius: 10, border: "1px solid var(--n-2a2a2a)", background: "var(--n-161616)", fontWeight: 900, fontSize: 14, letterSpacing: 0.8, cursor: "pointer", fontFamily: "'Barlow Condensed', sans-serif" };
const row = { display: "block", width: "100%", minHeight: 46, padding: "10px 4px", background: "none", border: "none", borderBottom: "1px solid var(--n-1e1e1e)", color: "var(--n-f0f0f0)", fontSize: 15.5, textAlign: "left", cursor: "pointer", fontFamily: "'Barlow', sans-serif" };
