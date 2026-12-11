// The "Dashboard zoom intro" (170, DashIntro.jsx): timing, whether this
// phone has already seen it (it plays once), and whether to play it now.
import { isOnFor } from "./featureRules.js";

// The zoom is kept small (ZOOM) so the screen doesn't go blurry; the fade
// starts during it and finishes the move into the app.
export const ZOOM = 3.4;
export const INTRO_TIMING = { lightAt: 450, zoomAt: 1400, zoomMs: 1200, fadeAt: 2200, doneAt: 2600 };

// "play", "skip", or "wait" (the switches haven't loaded yet, so we don't
// know: a feature with no saved switch counts as on, which would play it
// even when an admin has it off). The welcome screen is signed out, so it
// plays only when the switch is at ALL.
export function introPlan({ row, seen, reducedMotion }) {
  if (seen || reducedMotion) return "skip";
  if (!row) return "wait";
  return isOnFor(row, null) ? "play" : "skip";
}
// How long to wait for the switches before giving up on the intro.
export const INTRO_WAIT_MS = 1500;

const KEY = "tunr.dashIntro.seen";

export function introSeen(storage = globalThis.localStorage) {
  try {
    return Boolean(storage?.getItem(KEY));
  } catch (e) {
    return true; // quiet: storage blocked (private window); don't replay the intro on every open
  }
}

export function markIntroSeen(storage = globalThis.localStorage) {
  try {
    storage?.setItem(KEY, "1");
  } catch (e) {
    // quiet: storage blocked; worst case it plays again next time, and it's skippable
  }
}
