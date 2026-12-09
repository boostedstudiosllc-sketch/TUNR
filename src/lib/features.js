// Feature switches, the phone's side. useFeature("flicks") is true unless an
// admin switched it off. Remembered on the phone so a hidden feature doesn't
// flash on while TUNR starts. The list: featureRules.js.
import { useSyncExternalStore } from "react";
import { supabase } from "./supabase.js";
import { withReason, friendlyWriteError } from "./errors.js";
import { flagsFrom } from "./featureRules.js";

const CACHE = "tunr.features.v1";
const subs = new Set();
let flags = read();

function read() {
  try {
    return flagsFrom(JSON.parse(localStorage.getItem(CACHE) || "[]"));
  } catch (e) {
    return flagsFrom([]); // quiet: no saved copy (private window); everything shows until the switches load
  }
}
function set(rows) {
  flags = flagsFrom(rows);
  try {
    localStorage.setItem(CACHE, JSON.stringify(rows));
  } catch (e) {
    // quiet: only the start-up copy is lost; the switches still apply now
  }
  subs.forEach((fn) => fn());
}
const subscribe = (fn) => (subs.add(fn), () => subs.delete(fn));

export const isOn = (key) => flags[key] !== false;
export const useFeature = (key) => useSyncExternalStore(subscribe, () => flags[key] !== false, () => true);
export const useFlags = () => useSyncExternalStore(subscribe, () => flags, () => flags);

export async function loadFlags() {
  if (!supabase) return flags;
  const { data, error } = await supabase.from("feature_flags").select("id, enabled");
  if (error) throw new Error(withReason("Couldn't check which features are on.", error));
  set(data || []);
  return flags;
}

// Admins: save one or more switches [{ id, enabled }].
export async function saveFlags(rows, what = rows.length > 1 ? "Couldn't save those switches." : "Couldn't save that switch.") {
  if (!supabase) throw new Error("Couldn't save that. (no connection to TUNR's server)");
  const { error } = await supabase.from("feature_flags").upsert(rows.map((r) => ({ id: r.id, enabled: r.enabled })));
  if (error) throw new Error(friendlyWriteError(error, what));
  return loadFlags();
}
