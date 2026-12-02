// Claiming a meet (153_meet_claims.sql): words for the screens. No database
// imports, so tests can load it.

const ERRORS = {
  not_signed_in: "Sign in to claim this meet.",
  unconfirmed: "Confirm your email first. Tap the link we emailed you.",
  not_found: "This meet isn't listed any more.",
  owned: "This meet already has a host on TUNR. If it's yours and someone else posted it, report the meet.",
  host_reserved: "This meet is listed under a verified host's name, so only that host can claim it.",
  cancelled: "This meet is cancelled, so it can't be claimed.",
  past: "This meet is over, so there's nothing to claim.",
  has_tickets: "This meet has ticket sales from a previous host, so TUNR handles it. Report the meet if it's yours.",
  bad_instagram: "Enter the Instagram handle that posts this meet, like @locals_and_legends.",
  bad_note: "Keep the note under 300 characters.",
  rate_limited: "You have 5 claims waiting already. Wait for those to be checked.",
  not_pending: "That claim was already decided.",
  note_needed: "Say why it's not approved; the claimant sees it.",
};
export const claimError = (code, what = "Couldn't claim the meet.") => ERRORS[code] || `${what} (${String(code || "unknown").replace(/_/g, " ")})`;

// "@locals_and_legends" or " Locals_And_Legends " → "locals_and_legends"; "" if it isn't a handle.
export function cleanHandle(text) {
  const h = String(text || "").trim().replace(/^@/, "").toLowerCase();
  return /^[a-z0-9._]{1,30}$/.test(h) ? h : "";
}

// What the claim sheet shows, from my_meet_claim().
export function claimStage(state) {
  if (!state) return "loading";
  const c = state.claim;
  if (c?.status === "pending") return "pending";
  if (state.reason === "owned") return c?.status === "approved" ? "yours" : "owned";
  if (state.reason === "host_reserved") return "reserved";
  if (state.claimable === false) return "closed";
  if (state.instant) return "instant";
  if (c?.status === "rejected") return "rejected";
  return "start";
}

// The steps for the Instagram code.
export const codeSteps = (code, handle) => [
  `Open Instagram as @${handle} (the account that posts this meet).`,
  `Add ${code} anywhere in your bio. You can remove it once you're approved.`,
  "We check it and alert you, usually within a day.",
];
