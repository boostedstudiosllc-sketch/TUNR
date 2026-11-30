// Help assistant wording, with no network (unit-tested in test/help.test.js).
import { errorReason } from "./errors.js";

const ERRORS = {
  not_configured: "TUNR Help isn't switched on yet. Email boostedstudiosllc@gmail.com and we'll answer.",
  too_long: "That's a long one. Keep a question under 500 characters.",
  bad_request: "Type a question first.",
  busy: "TUNR Help is busy right now. Try again in a few minutes, or use Settings → Contact us.",
};

export function helpError(code, body = {}) {
  if (code === "rate_limit") return `That's ${body.limit || "today's"} questions today, the daily limit. Try again tomorrow, or use Settings → Contact us.`;
  if (ERRORS[code]) {
    // The technical reason (e.g. Google's quota message) goes to the admins' log.
    if (body.detail) errorReason(body.detail, ERRORS[code]);
    return ERRORS[code];
  }
  return `TUNR Help couldn't answer. (${errorReason(body.detail || code)})`;
}

export const HELP_NOTE = "Answers come from an AI and can be wrong. It can't see your account. For anything important, use Contact us.";

// The topic of a question, worked out on the phone from a fixed list, so a
// 👍/👎 can be counted by topic without saving anything the member typed.
// The same list is checked by the database (140_help_ratings.sql).
const TOPICS = [
  ["drives", /\b(drive log|drives?|record(ing)?|replay|miles? leaderboard|route)\b/i],
  ["streak", /\b(streak|pit stop|restore)\b/i],
  ["points", /\b(points?|rewards?|scratch|spin|boost day|check ?in|tunr tuesdays?)\b/i],
  ["membership", /\b(tunr\+|tunr plus|member(ship)?|subscri|cancel (my )?(plan|tunr)|billing)\b/i],
  ["shop", /\b(merch|shop|hat|shirt|order|shipping|sticker)\b/i],
  ["parts", /\b(parts?|listing|sell|buy|fit(s|ment| check)?|marketplace|seller)\b/i],
  ["hosting", /\b(post (a )?meet|host|flyer|promot|co-?host|cancel (the |a |my )?meet|edit (my )?meet|award)\b/i],
  ["linkups", /\b(linkups?|who'?s down|convoy|shout)\b/i],
  ["garage", /\b(garage|my car|add (a )?car|vin|build sheet|3d)\b/i],
  ["alerts", /\b(alerts?|notifications?|push|remind)\b/i],
  ["account", /\b(account|password|email|sign ?(in|up)|log ?(in|out)|username|delete|profile|privacy|block)\b/i],
  ["games", /\b(games?|arcade|rush|drift|kart|turbo ball|drag|park up|guess the car)\b/i],
  ["community", /\b(forums?|clubs?|photo spots?|chat|comment|follow)\b/i],
  ["meets", /\b(meets?|rsvp|events?|car shows?|cruise-?ins?|map|near me|waze|directions)\b/i],
];
export const HELP_TOPICS = [...TOPICS.map(([t]) => t), "other"];
export function topicOf(question) {
  const q = String(question || "");
  for (const [topic, re] of TOPICS) if (re.test(q)) return topic;
  return "other";
}
