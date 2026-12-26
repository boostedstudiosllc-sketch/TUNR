// Maps database errors from writes into user-facing copy.
//
// Kept separate from store.js so it can be unit tested in plain Node —
// store.js reaches Vite's import.meta.env through supabase.js, which isn't
// available outside a Vite build.

const WRITE_ERROR_COPY = {
  rate_limit_comments:
    "You're commenting quickly — give it a few minutes and try again.",
  duplicate_comment: "You already posted that comment.",
  rate_limit_events_hourly:
    "You've posted several meets in the last hour. Try again a bit later.",
  rate_limit_events_daily:
    "You've hit the daily limit for posting meets. Try again tomorrow.",
  rate_limit_photos:
    "You're posting photos quickly — give it a few minutes and try again.",
  photo_limit_per_meet: "That's the photo limit for one meet.",
  bad_photo_url: "That photo has to be uploaded from your phone, not linked from another site.",
  car_photo_not_ours: "A car's photo has to be one you uploaded to TUNR, not a link to another site.",
  event_photo_not_ours: "A meet's picture or flyer has to be uploaded to TUNR, not linked from another site.",
  rate_limit_requests:
    "We've had several requests about this recently. Email us instead and we'll sort it out.",
  not_listable:
    "That meet was posted by its organizer — use Report on the meet instead.",
  duplicate_request: "You've already sent us that request — we'll be in touch.",
  host_reserved:
    "That host name belongs to a verified host. Post under your own handle.",
  meet_cancelled: "This meet was cancelled, so it isn't taking RSVPs.",
  meet_has_tickets: "A meet that sold tickets can't be deleted. Cancel it instead: every buyer is refunded, then it can go.",
  linkup_terms_required: "Agree to the linkup rules first.",
  linkup_starts_within_2_hours: "A linkup has to start within the next 2 hours.",
  linkup_start_passed: "That start time has already passed. Pick a later time.",
  linkup_starts_too_far: "A linkup can start today or tomorrow. For anything further out, post a meet.",
  linkup_already_live: "You already have a linkup coming up or going on. End or cancel it before starting another.",
  rate_limit_linkups: "That's 6 linkups today — the limit. Try again tomorrow.",
  linkup_over: "That linkup is over or was cancelled.",
  linkup_is_yours: "That's your own linkup — you're already in.",
  linkup_unavailable: "You can't join that linkup.",
  linkup_chat_closed: "This linkup's chat has closed.",
  rate_limit_messages: "You're sending messages quickly — wait a minute and try again.",
  needs_a_car: "Add your car to your garage first — confirmations come from car owners.",
  not_a_photographer: "They haven't turned on the photographer badge.",
  confirmation_blocked: "You can't confirm this photographer.",
  rate_limit_confirmations: "That's 10 confirmations today — the limit. Try again tomorrow.",
  admins_only: "Only TUNR admins can do that.",
  sticker_order_locked: "That sticker order can't be changed now (it's paid, sent or already cancelled).",
  sticker_order_missing: "That sticker order no longer exists.",
  rate_limit_forums: "That's 3 new forums this week — the limit. Try again in a few days.",
  forum_name_taken: "There's already a forum with that name — join that one, or pick another name.",
  forum_unavailable: "That forum isn't available any more.",
  rate_limit_posts: "That's 5 posts in an hour — the limit. Try again a bit later.",
  post_unavailable: "That post was removed.",
  post_locked: "This post is locked — no new comments.",
  bad_reply: "The comment you replied to is gone.",
  bad_solution: "Pick a comment on this post as the answer.",
  mods_only: "Only this forum's moderators can do that.",
  rate_limit_clubs: "That's 2 new clubs this month — the limit.",
  rate_limit_reports: "You've sent a lot of reports in a short time. Try again in an hour, or email us if it's urgent.",
  club_name_taken: "There's already a club with that name — pick another.",
  club_unavailable: "You can't join that club.",
  club_admins_only: "Only the club's owner or admins can do that.",
  owner_only: "Only the club's owner can do that.",
  cant_change_owner: "The club's owner can't be removed or changed.",
  not_a_member: "They aren't in this club any more.",
  profiles_bio_length_check: "Your bio has to be 160 characters or fewer, on 5 lines at most.",
  profiles_avatar_url_check: "Profile photos have to be uploaded through TUNR — pick the photo again.",
  redemption_already_decided: "That claim was already handed over or cancelled. Refresh to see it.",
  redemption_not_found: "That claim no longer exists.",
  checkin_already_voided: "That check-in was already removed.",
  checkin_not_found: "That check-in no longer exists.",
  note_required: "Add a reason. The person sees it in their points history.",
  bad_points_amount: "Use a number of points between -10000 and 10000 (not 0).",
  purchase_already_decided: "That purchase was already approved or rejected. Refresh to see it.",
  purchase_not_found: "That purchase no longer exists.",
  event_not_found: "That meet no longer exists.",
  detail_day_closed: "Boosted Detailing isn't booking that day. Pick one of the open days on the calendar.",
  detail_outside_hours: "That detail wouldn't finish before closing. Pick an earlier time.",
  detail_bad_time: "Pick one of the start times on the calendar.",
  detail_too_soon: "That's too soon to book. Pick a time at least 12 hours from now.",
  detail_too_far: "That's too far ahead. Bookings open 60 days out.",
  detail_slot_taken: "Someone just booked that time. Pick another one.",
  detail_too_many: "You already have two details booked. Cancel one to book another.",
  rate_limit_detail: "You've booked and cancelled a lot today. Try again tomorrow.",
  detail_bad_service: "Pick a detail and add-ons from the list.",
  detail_need_car: "Add your car's year, make and model.",
  detail_bad_phone: "That phone number doesn't look right.",
  detail_bad_email: "That email address doesn't look right.",
  detail_booking_not_found: "That booking no longer exists.",
  detail_already_started: "That detail has already started, so it can't be cancelled here. Message Boosted Detailing instead.",
  detail_bad_days: "Pick days from Sunday to Saturday.",
  not_signed_in: "Sign in first.",
  purchase_duplicate: "That order number has already been added. Each order counts once.",
  purchase_amount_check: "Use an amount between $1 and $10,000.",
  purchase_claims_order_once: "That order number has already been added. Each order counts once.",
  points_settings_points_per_dollar_check: "Points per $1 has to be between 0 and 1000.",
  points_settings_member_bonus_check: "The membership bonus has to be between 0 and 100,000 points.",
  rewards_min_spend_cents_check: "The minimum spend has to be between $0 and $100,000.",
  issue_already_answered: "That report was already answered. Refresh to see it.",
  issue_not_found: "That report no longer exists.",
  card_count_check: "Make between 1 and 500 cards at a time.",
  point_cards_points_check: "Each card can give between 1 and 100,000 points.",
  point_cards_label_check: "Say what the cards are for, in up to 60 characters.",
  listings_fit_years_check: "The last year it fits can't be before the first.",
  fitment_required: "Say which car the part fits: make, model and year (or tick Universal).",
  invite_to_unlock_cars: "Invite 1 friend (or join TUNR+) to add more cars. Profile → 🎁 Invite.",
  invite_to_unlock_clubs: "Invite 1 friend (or join TUNR+) to start your own club. Profile → 🎁 Invite.",
  invite_to_unlock_flair: "Invite 5 friends (or join TUNR+) to unlock profile colors. Profile → 🎁 Invite.",
  profiles_profile_color_check: "Pick one of the colors shown.",
  points_meets_points_check: "Boosted meets give 1 to 10 points.",
  rewards_cost_check: "A reward has to cost between 1 and 100,000 points.",
  rewards_title_check: "Give the reward a name of up to 80 characters.",
  rewards_per_person_check: "Max per person has to be between 1 and 50.",
  confirm_email_first:
    "Confirm your email first — tap the link we emailed you (or “Resend email” at the top of the app).",
};

// The raw reason, as the database or browser said it: "permission denied for
// table vehicles". For admins (the app error log), not for members.
export function technicalReason(error) {
  if (!error) return "";
  if (typeof error === "string") return error.replace(/\s+/g, " ").trim().slice(0, 300);
  const raw = String(error.message || error.error_description || error.error || error.code || error.status || "").trim();
  const code = error.code && error.code !== raw ? ` [${error.code}]` : "";
  return `${raw.replace(/\s+/g, " ")}${code}`.slice(0, 300);
}

// Plain-words reasons for members. Order matters: the first match wins.
const PLAIN = [
  [/failed to fetch|networkerror|load failed|network request failed|no connection|ERR_INTERNET|ERR_NETWORK|offline/i, "no connection"],
  [/denied geolocation|geolocation.*(denied|blocked)|location (access|permission).*(denied|blocked)|User denied/i, "location is blocked for TUNR. Allow it in your phone's settings"],
  [/position unavailable|unable to determine (your )?(position|location)|POSITION_UNAVAILABLE/i, "your phone couldn't find where you are"],
  [/jwt|token (is )?expired|invalid (refresh )?token|not authenticated|PGRST30[123]|session (expired|not found)/i, "you've been signed out. Sign in again"],
  [/exceeded the maximum allowed size|payload too large|entity too large|\b413\b/i, "that file is too big"],
  [/mime type .*not supported|invalid mime type|InvalidMimeType/i, "that type of file can't be uploaded. Use a photo"],
  [/permission denied|row-level security|insufficient privilege|\[42501\]|not allowed|forbidden|\b403\b/i, "you don't have access to that"],
  [/duplicate key|already exists|\[23505\]/i, "that's already saved"],
  [/foreign key|\[23503\]/i, "something it belongs to is gone"],
  [/violates check constraint|violates not-null|invalid input syntax|value too long|out of range|\[2(3514|3502|2P02|2001|2003)\]/i, "something in it wasn't valid"],
  [/timed? ?out|timeout|\[57014\]/i, "it took too long. Try again"],
  [/too many requests|rate limit|\b429\b/i, "too many tries. Wait a minute and try again"],
  [/PGRST116|JSON object requested, multiple \(or no\) rows|0 rows|\b404\b|object not found/i, "it isn't there any more"],
  [/does not exist|schema cache|could not find the (function|table)|PGRST20[0-9]|\[(42883|42P01|42703)\]/i, "TUNR is being updated. Try again in a few minutes"],
  [/\b50[0-9]\b|internal server error|bad gateway|service unavailable|restarting|upstream|XX000|\[53[0-9]{3}\]|too many connections|server error/i, "TUNR's server is having trouble. Try again in a minute"],
];
// Words that only a developer would understand.
const TECHNICAL = /\b(table|relation|column|function|schema|constraint|syntax|operator|uuid|jsonb|PGRST|SQLSTATE|postgres|supabase|TypeError|ReferenceError|SyntaxError|undefined|null value|is not a function|Cannot read prop|stack|API key|sk_(test|live)|stripe|webhook|env|VITE_|HTTP \d{3}|status \d{3}|API \d{3})\b|PGRST\w*|\b[A-Z][A-Z0-9]*_[A-Z0-9_]*(KEY|SECRET|TOKEN|URL|PASS)\b|\[[0-9A-Z]{5}\]/i;

// Would a member need a developer to understand this?
export function looksTechnical(text) {
  const t = String(text || "");
  return TECHNICAL.test(t) || PLAIN.some(([pattern, words]) => words !== "no connection" && pattern.test(t));
}

// The reason shown to members: plain words, never table or function names.
// The technical one goes to the admins' app error log (onTechnicalError).
// "Couldn't save that car. (you don't have access to that)"
export function errorReason(error, context = "") {
  let raw = technicalReason(error);
  if (!raw) return "";
  // Already one of our sentences, "Couldn't … (reason)": just its reason.
  const ours = raw.match(/^(?:Couldn't|Can't)[^(]*\((.+)\)\.?$/);
  if (ours) return ours[1];
  let plain = null;
  for (const [pattern, words] of PLAIN) {
    if (pattern.test(raw)) {
      plain = words;
      break;
    }
  }
  // A database code from our own rules ("meet_cancelled"): in words.
  if (!plain && /^[a-z]+(_[a-z0-9]+)+$/.test(raw)) plain = raw.replace(/_/g, " ");
  if (!plain && TECHNICAL.test(raw)) plain = "something went wrong on our side";
  // Plain enough already: shown without its error code.
  if (!plain) return raw.replace(/ \[[^\]]+\]$/, "").slice(0, 140);
  if (plain !== "no connection") report(raw, context ? `${context} (${plain})` : plain);
  return plain;
}

// Where technical reasons go (App.jsx sends them to the admins' log).
let sink = null;
export function onTechnicalError(fn) {
  sink = fn;
}
function report(detail, shown) {
  try {
    sink?.(detail, shown);
  } catch (e) {
    console.warn("app error log:", e.message); // quiet: the member already saw the message
  }
}

// The message already says why in plain words: the technical part only goes
// to the admins' log.
function explained(message, error) {
  errorReason(error, message);
  return message;
}

export function withReason(message, error) {
  const reason = errorReason(error, message);
  return reason ? `${message} (${reason})` : message;
}

// `fallback` is what the caller would have said anyway; known database
// errors get their own wording, anything else gets the fallback plus the
// reason.
export function friendlyWriteError(error, fallback) {
  const message = (error && error.message) || "";
  for (const marker of Object.keys(WRITE_ERROR_COPY)) {
    if (message.includes(marker)) return WRITE_ERROR_COPY[marker];
  }
  return withReason(fallback, error);
}

// Sign-up and log-in failures from Supabase Auth, in plain words with the
// real reason after them, e.g. "Sign-up emails are maxed out … (email rate
// limit exceeded)".
export function authErrorMessage(error) {
  const msg = (error && error.message) || "";
  const code = (error && error.code) || "";
  if (/invalid login credentials/i.test(msg)) return "Wrong email or password.";
  if (/email not confirmed/i.test(msg)) return "Confirm your email first — check your inbox (and spam).";
  if (/already registered|already been registered/i.test(msg) || code === "user_already_exists")
    return "That email already has an account. Tap LOG IN instead.";
  if (/password/i.test(msg) && /(short|least|6)/i.test(msg)) return explained("Password must be at least 6 characters.", error);
  if (code === "over_email_send_rate_limit" || /email rate limit/i.test(msg))
    return explained(
      "TUNR has hit its limit on sign-up emails for now, so new accounts can't be created for a bit. This isn't your fault — try again in an hour, or log in if you already have an account.",
      error
    );
  if (code === "over_request_rate_limit" || /rate limit|too many/i.test(msg))
    return explained("Too many tries from this device. Wait a few minutes and try again.", error);
  if (code === "email_address_not_authorized" || /not authorized/i.test(msg))
    return withReason("TUNR can't send a confirmation email to that address yet.", error);
  if (code === "email_address_invalid" || (/invalid/i.test(msg) && /email/i.test(msg)))
    return withReason("The sign-up service rejected that email address.", error);
  return withReason("Couldn't sign you in.", error);
}
