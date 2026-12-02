// Claiming a meet (153_meet_claims.sql): the network side. Words: claimRules.js.
import { supabase } from "./supabase.js";
import { withReason } from "./errors.js";
import { claimError } from "./claimRules.js";

export async function loadMyClaim(eventId) {
  const { data, error } = await supabase.rpc("my_meet_claim", { p_event: eventId });
  if (error) throw new Error(withReason("Couldn't check this meet's claim.", error));
  return data;
}

// → { status: "claimed" } (a verified host, instantly) or { status: "pending", code, instagram }
export async function claimMeet(eventId, instagram = null, note = null) {
  const { data, error } = await supabase.rpc("start_meet_claim", { p_event: eventId, p_instagram: instagram, p_note: note });
  if (error) throw new Error(withReason("Couldn't claim the meet.", error));
  if (data?.status !== "claimed" && data?.status !== "pending") throw new Error(claimError(data?.status));
  return data;
}

export async function withdrawClaim(eventId) {
  const { data, error } = await supabase.rpc("withdraw_meet_claim", { p_event: eventId });
  if (error) throw new Error(withReason("Couldn't withdraw the claim.", error));
  if (data?.status !== "ok") throw new Error(claimError(data?.status, "Couldn't withdraw the claim."));
}

export async function loadClaimsAdmin(status = "pending") {
  const { data, error } = await supabase.rpc("admin_meet_claims", { p_status: status });
  if (error) throw new Error(withReason("Couldn't load meet claims.", error));
  return data || [];
}

export async function decideClaim(id, approve, note = null) {
  const { data, error } = await supabase.rpc("admin_decide_meet_claim", { p_id: id, p_approve: approve, p_note: note || null });
  if (error) throw new Error(withReason("Couldn't save that decision.", error));
  if (data?.status !== "ok") throw new Error(claimError(data?.status, "Couldn't save that decision."));
}
