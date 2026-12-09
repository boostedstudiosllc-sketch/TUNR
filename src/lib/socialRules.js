// Notes, stories and messages (161): limits, words and small helpers shared
// by the screens (Stories.jsx, Messages.jsx) and src/lib/social.js. The
// database checks the same limits.

export const NOTE_MAX = 60;
export const CAPTION_MAX = 120;
export const DM_MAX = 1000;
export const STORY_SECONDS = 5; // each story shows this long before the next
export const STORY_HOURS = 24;
export const REQUEST_LIMIT = 3; // messages in a request before the other person answers

// The audience setting for notes and stories.
export const AUDIENCES = [
  { id: "everyone", label: "Everyone", sub: "Anyone on TUNR (except people you block)." },
  { id: "followers", label: "Followers", sub: "Only people who follow you." },
  { id: "mutuals", label: "People you follow back", sub: "Only followers you follow too." },
];
// Where messages land (Instagram's message controls). People you follow
// always reach your chats.
export const DM_FOLLOWERS = [
  { id: "requests", label: "Message requests", sub: "You choose whether to answer." },
  { id: "chats", label: "Chats", sub: "Straight into your chats." },
];
export const DM_OTHERS = [
  { id: "requests", label: "Message requests", sub: "You choose whether to answer." },
  { id: "none", label: "Don't receive", sub: "They can't message you at all." },
];

// Plain words for each status the database sends back.
const WORDS = {
  not_signed_in: "Sign in first.",
  unconfirmed: "Confirm your email first (check your inbox for the link).",
  bad_note: `Notes are 1 to ${NOTE_MAX} characters.`,
  bad_photo: "That photo didn't upload properly. Try picking it again.",
  bad_caption: `Captions are up to ${CAPTION_MAX} characters.`,
  bad_meet: "That meet isn't on TUNR anymore.",
  rate_limited: "That's a lot in a short time. Try again in a bit.",
  bad_request: `Messages are 1 to ${DM_MAX} characters.`,
  not_found: "That chat or person isn't there anymore.",
  not_accepting: "They aren't taking messages from you.",
  wait_for_accept: `You've sent ${REQUEST_LIMIT} messages. Wait for them to accept your request.`,
  bad_story: "That flick is gone, so you can't reply to it.",
  already: "You've already reported this. Thanks, we're on it.",
};

// "Couldn't send that. (They aren't taking messages from you.)"; unknown
// statuses show as themselves so the cause is never hidden.
export function socialError(status, what = "Couldn't do that.") {
  const words = WORDS[status];
  return `${what} (${words || status || "no answer from TUNR"})`;
}

// Where a first message to someone would land, for their profile and the chat box.
export function messageHint(where, name = "they") {
  if (where === "chat") return "";
  if (where === "request") return `This goes to ${name === "they" ? "their" : `@${name}'s`} message requests until they accept.`;
  if (where === "not_accepting") return `${name === "they" ? "They aren't" : `@${name} isn't`} taking messages.`;
  return "";
}

// "now", "5m", "3h", "2d": how long ago, Instagram style.
export function ago(when, now = Date.now()) {
  const t = typeof when === "string" ? Date.parse(when) : +when;
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d`;
  return `${Math.floor(s / (86400 * 7))}w`;
}

// The time line between messages: "Sun 12:21 PM" within the last 6 days,
// with the date after that ("Nov 15, 12:21 PM"), and the year if it isn't this one.
export function chatTime(when, now = Date.now()) {
  const t = typeof when === "string" ? Date.parse(when) : +when;
  if (!Number.isFinite(t)) return "";
  const d = new Date(t);
  const recent = now - t < 6 * 86400 * 1000 && now >= t - 60000;
  const opts = recent
    ? { weekday: "short", hour: "numeric", minute: "2-digit" }
    : { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", ...(d.getFullYear() !== new Date(now).getFullYear() ? { year: "numeric" } : {}) };
  return d.toLocaleString("en-US", opts);
}

// The file name a story photo is uploaded as: <user>/<random>.jpg (the
// database only accepts that shape, in your own folder).
export function storyPath(userId, rand = () => Math.random().toString(36).slice(2)) {
  const name = `${Date.now().toString(36)}-${rand()}${rand()}`.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
  return `${userId}/${name.padEnd(8, "0")}.jpg`;
}

// Which story to show after a tap: left third goes back, the rest goes on.
// → { index } of the next story, or { done: "next" | "prev" } past either end.
export function stepStory(index, count, tapX, width) {
  const back = width > 0 && tapX < width / 3;
  const next = index + (back ? -1 : 1);
  if (next < 0) return { done: "prev" };
  if (next >= count) return { done: "next" };
  return { index: next };
}

// Show "Seen" under your last message once they've read past it.
export function seenLine(messages, me, otherReadAt) {
  const mine = [...(messages || [])].reverse().find((m) => m.sender_id === me);
  if (!mine || !otherReadAt) return "";
  const last = messages[messages.length - 1];
  if (last?.sender_id !== me) return "";
  return Date.parse(otherReadAt) >= Date.parse(mine.created_at) ? "Seen" : "";
}
