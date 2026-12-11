// The "Dashboard zoom intro" (170, DashIntro.jsx): timing, and whether this
// phone has already seen it (it plays once).
export const INTRO_TIMING = { lightAt: 450, zoomAt: 1500, zoomMs: 1300, fadeAt: 2650, doneAt: 3000 };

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
