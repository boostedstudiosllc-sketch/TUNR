// Meet ratings, host reputation and lot alerts (150): words for the screens.
// No database imports, so tests can load it.

export const REASONS = [
  ["empty", "Barely anyone / nothing there"],
  ["shut_down", "Got shut down"],
  ["reckless", "Reckless driving"],
  ["wrong_info", "Wrong time or place"],
  ["other", "Something else"],
];

// "👍 92% · 48 ratings" / "New host" (under 5 ratings).
export function repLine(rep) {
  if (!rep || !rep.shown) return "New host: not enough ratings yet";
  return `👍 ${rep.percent}% · ${rep.ratings} rating${rep.ratings === 1 ? "" : "s"}`;
}
export const repTone = (rep) => (!rep?.shown ? "new" : rep.percent >= 80 ? "good" : rep.percent >= 60 ? "ok" : "bad");

export const LOT_KINDS = [
  ["police", "🚨", "Police are here", "Tells everyone to leave calmly and quietly."],
  ["move", "📍", "We're moving", "Sends everyone the new spot."],
  ["ending", "🏁", "Wrapping up", "Tells everyone to leave quietly."],
  ["custom", "📣", "Message", "Up to 140 characters."],
];

// One alert as shown on the meet.
export function lotAlertText(a) {
  switch (a?.kind) {
    case "police":
      return { icon: "🚨", title: "Police are here", body: `Leave calmly and quietly. No burnouts, no revving.${a.message ? ` ${a.message}` : ""}`, urgent: true };
    case "move":
      return { icon: "📍", title: `Moving to ${a.place || "a new spot"}`, body: a.message || "Drive there at legal speeds.", urgent: true };
    case "ending":
      return { icon: "🏁", title: "Wrapping up", body: `Leave quietly so we can keep this spot.${a.message ? ` ${a.message}` : ""}`, urgent: false };
    default:
      return { icon: "📣", title: "From the host", body: a?.message || "", urgent: false };
  }
}

const ERRORS = {
  not_signed_in: "Sign in first.",
  unconfirmed: "Confirm your email first.",
  bad_rating: "Pick 👍 or 👎.",
  not_found: "That meet isn't listed any more.",
  own_meet: "Hosts can't rate their own meet.",
  not_there: "Only people who checked in can rate a meet, up to 3 days after.",
  not_host: "Only the meet's hosts can send lot alerts.",
  not_happening: "Lot alerts work while the meet is on.",
  bad_kind: "Pick what's happening.",
  bad_message: "Write a message (up to 140 characters).",
  bad_place: "Say where everyone's moving to.",
  too_soon: "You just sent one. Wait a few minutes before the next.",
  too_many: "That's the most lot alerts for one meet.",
};
export const rateError = (code, what = "Couldn't do that.") => ERRORS[code] || `${what} (${String(code || "unknown").replace(/_/g, " ")})`;
