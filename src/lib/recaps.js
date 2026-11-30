// Meet recaps (147_meet_recaps.sql): the network side. Words: recapRules.js.
import { supabase } from "./supabase.js";
import { withReason } from "./errors.js";

// The day of this meet's latest recap, or null (152).
export async function loadRecapDay(eventId) {
  const { data, error } = await supabase.rpc("meet_recap_day", { p_event: eventId });
  if (error) throw new Error(withReason("Couldn't check for a recap.", error));
  return data || null;
}

export async function loadRecap(eventId, day = null) {
  const { data, error } = await supabase.rpc("meet_recap", { p_event: eventId, p_day: day });
  if (error) throw new Error(withReason("Couldn't load the recap.", error));
  return data;
}
