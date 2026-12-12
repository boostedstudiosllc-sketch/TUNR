// Feature switches, the phone's side. useFeature("forums") is true unless an
// admin switched it off, or it's still rolling out (168) and this person
// isn't in it yet. Remembered on the phone so a hidden feature doesn't flash
// on while TUNR starts. The list and the rules: featureRules.js.
import { useSyncExternalStore } from "react";
import { supabase } from "./supabase.js";
import { withReason, friendlyWriteError } from "./errors.js";
import { flagsFrom, saveFailMessage } from "./featureRules.js";

const CACHE = "tunr.features.v1";
const subs = new Set();
let rows = [];
let viewer = null; // { id, isAdmin } once the profile loads; null signed out
let flags = flagsFrom([]);
read();

function read() {
  try {
    const saved = JSON.parse(localStorage.getItem(CACHE) || "[]");
    // Older copies were just the rows.
    rows = Array.isArray(saved) ? saved : saved.rows || [];
    viewer = Array.isArray(saved) ? null : saved.viewer || null;
  } catch (e) {
    rows = []; // quiet: no saved copy (private window); everything shows until the switches load
  }
  flags = flagsFrom(rows, viewer);
}
function changed() {
  flags = flagsFrom(rows, viewer);
  try {
    localStorage.setItem(CACHE, JSON.stringify({ rows, viewer }));
  } catch (e) {
    // quiet: only the start-up copy is lost; the switches still apply now
  }
  subs.forEach((fn) => fn());
}
const subscribe = (fn) => (subs.add(fn), () => subs.delete(fn));

export const isOn = (key) => flags[key] !== false;
export const useFeature = (key) => useSyncExternalStore(subscribe, () => flags[key] !== false, () => true);
export const useFlags = () => useSyncExternalStore(subscribe, () => flags, () => flags);
// Who the switches are being worked out for (null: signed out or not known yet).
export const viewerNow = () => viewer;
// A feature's saved switch, if this phone has one (cached or loaded).
export const savedRow = (key) => rows.find((r) => r?.id === key) || null;
// The saved rows, for the admin screen's stages.
export const useFlagRows = () => useSyncExternalStore(subscribe, () => rows, () => rows);

// Who's looking: App sets it when the profile loads (and null on sign-out).
export function setViewer(next) {
  const v = next?.id ? { id: next.id, isAdmin: Boolean(next.isAdmin) } : null;
  if (v?.id === viewer?.id && v?.isAdmin === viewer?.isAdmin) return;
  viewer = v;
  changed();
}

export async function loadFlags() {
  if (!supabase) return flags;
  const { data, error } = await supabase.from("feature_flags").select("id, enabled, audience, percent");
  if (error) throw new Error(withReason("Couldn't check which features are on.", error));
  rows = data || [];
  changed();
  return flags;
}

// Admins: save one or more switches [{ id, enabled, audience, percent }] (rowFor makes them).
export async function saveFlags(list, what = saveFailMessage(list.length)) {
  if (!supabase) throw new Error("Couldn't save that. (no connection to TUNR's server)");
  const { error } = await supabase
    .from("feature_flags")
    .upsert(list.map((r) => ({ id: r.id, enabled: r.enabled, audience: r.audience || "everyone", percent: r.percent || 100 })));
  if (error) throw new Error(friendlyWriteError(error, what));
  return loadFlags();
}
