// Meet recaps (147_meet_recaps.sql): the network side. Words: recapRules.js.
import { supabase } from "./supabase.js";
import { withReason } from "./errors.js";

export async function loadRecap(eventId, day = null) {
  const { data, error } = await supabase.rpc("meet_recap", { p_event: eventId, p_day: day });
  if (error) throw new Error(withReason("Couldn't load the recap.", error));
  return data;
}
