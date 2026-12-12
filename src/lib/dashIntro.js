// The "Dashboard zoom intro" (170, DashIntro.jsx): timing, whether it has
// already played this visit (it plays each time someone opens TUNR, not on
// every screen change), and whether to play it now.
import { isOnFor } from "./featureRules.js";

// The zoom is kept small (ZOOM) so the screen doesn't go blurry; the fade
// starts during it and finishes the move into the app.
export const ZOOM = 3.4;
export const INTRO_TIMING = { lightAt: 450, zoomAt: 1400, zoomMs: 1200, fadeAt: 2200, doneAt: 2600 };

// "play", "skip", or "wait" (the switches haven't loaded yet, so we don't
// know: a feature with no saved switch counts as on, which would play it
// even when an admin has it off). viewer: { id, isAdmin } or null, for a
// rollout at ADMINS or a percentage.
export function introPlan({ row, seen, reducedMotion, viewer = null }) {
  if (seen || reducedMotion) return "skip";
  if (!row) return "wait";
  return isOnFor(row, viewer) ? "play" : "skip";
}
// How long to wait for the switches on a phone's very first visit before
// going in without the intro (after that, the saved copy answers at once).
export const INTRO_WAIT_MS = 2500;

// Per visit: sessionStorage clears when the tab or app is closed, and stays
// while you move around inside TUNR.
const KEY = "tunr.dashIntro.thisVisit";

export function introSeen(storage = globalThis.sessionStorage) {
  try {
    return Boolean(storage?.getItem(KEY));
  } catch (e) {
    return true; // quiet: storage blocked; don't risk replaying the intro on every screen
  }
}

export function markIntroSeen(storage = globalThis.sessionStorage) {
  try {
    storage?.setItem(KEY, "1");
  } catch (e) {
    // quiet: storage blocked; worst case it plays again on reload (under three seconds)
  }
}
