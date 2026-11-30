// Meet ratings, host reputation and lot alerts (150): the network side.
// Words: meetRatingRules.js.
import { supabase } from "./supabase.js";
import { withReason } from "./errors.js";
import { rateError } from "./meetRatingRules.js";

export async function loadMyRating(eventId) {
  const { data, error } = await supabase.rpc("my_meet_rating", { p_event: eventId });
  if (error) throw new Error(withReason("Couldn't load your rating.", error));
  return data;
}

export async function rateMeet(eventId, score, reason = null) {
  const { data, error } = await supabase.rpc("rate_meet", { p_event: eventId, p_score: score, p_reason: reason });
  if (error) throw new Error(withReason("Couldn't save your rating.", error));
  if (data?.status !== "ok") throw new Error(rateError(data?.status, "Couldn't save your rating."));
  return data;
}

// On a meet, pass its id: the rating is that meet's host's own (151), not
// everyone who has posted under the same name.
export async function loadHostRep(host, eventId = null) {
  if (!supabase || !host) return null;
  const { data, error } = await supabase.rpc("host_reputation", { p_host: host, p_event: eventId });
  if (error) throw new Error(withReason("Couldn't load the host's rating.", error));
  return data;
}

export async function loadLotAlerts(eventId) {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc("meet_lot_alerts", { p_event: eventId });
  if (error) throw new Error(withReason("Couldn't load the host's updates.", error));
  return data || [];
}

export async function sendLotAlert(eventId, kind, { message = null, place = null, lat = null, lng = null } = {}) {
  const { data, error } = await supabase.rpc("send_lot_alert", { p_event: eventId, p_kind: kind, p_message: message, p_place: place, p_lat: lat, p_lng: lng });
  if (error) throw new Error(withReason("Couldn't send the alert.", error));
  if (data?.status !== "ok") throw new Error(rateError(data?.status, "Couldn't send the alert."));
  return data;
}
