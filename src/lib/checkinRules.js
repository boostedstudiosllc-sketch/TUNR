// Check-in results in plain words (no database imports, so tests can load it).

// What each check-in result means, in plain words. Anything new falls
// through to its code, so the reason is never hidden.
export const CHECKIN_COPY = {
  not_signed_in: "Sign in to check in.",
  unconfirmed: "Confirm your email first. Tap the link we emailed you.",
  rate_limited: "Too many tries. Wait an hour and try again.",
  not_found: "This meet isn't available.",
  not_points_meet: "This meet doesn't give points.",
  posted_too_late: "This meet was posted less than a day before it started, so it doesn't give points.",
  own_meet: "Hosts don't earn points at their own meet.",
  not_happening: "Check-in opens 30 minutes before the meet starts and closes when it ends.",
  no_pin: "This meet has no map pin yet, so check-in can't confirm you're there. Ask the host to add the address.",
  location_needed: "Turn on location so TUNR can confirm you're at the meet (Settings → Location).",
  weak_location: "Your location isn't precise enough. Turn on precise location (or step outside) and try again.",
  already: "You already checked in to this meet today.",
  daily_limit: "That's 3 check-ins in 24 hours, the limit. Try again tomorrow.",
};

export function checkinMessage(result) {
  const status = result?.status || "unknown";
  if (status === "too_far") {
    const miles = (Number(result.distance_m || 0) / 1609.34).toFixed(1);
    return `You're about ${miles} miles from this meet. Check in once you're there.`;
  }
  if (status === "too_far_apart") {
    const where = result.prev_title ? `at ${result.prev_title}` : "at another meet";
    const mins = Number(result.minutes) || 0;
    const ago = mins >= 60 ? `${Math.floor(mins / 60)} hr ${mins % 60} min` : `${mins} min`;
    return `You checked in ${where} ${ago} ago, about ${Number(result.miles) || 0} miles away. That's farther than anyone could drive in that time, so this check-in wasn't counted. If your phone's location is wrong, restart it and try again.`;
  }
  return CHECKIN_COPY[status] || `Couldn't check in. (${status})`;
}
