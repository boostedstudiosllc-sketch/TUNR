// Seasons (141_seasons.sql): the network side. Words: seasonRules.js.
import { supabase } from "./supabase.js";
import { withReason } from "./errors.js";
import { cleanOrNull } from "./clean.js";

export async function loadSeasonBoard(key = null) {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc("season_leaderboard", { p_key: key });
  if (error) throw new Error(withReason("Couldn't load the season leaderboard.", error));
  return data;
}

export async function loadSeasonsAdmin() {
  const { data, error } = await supabase.rpc("admin_seasons");
  if (error) throw new Error(withReason("Couldn't load the seasons.", error));
  return data || [];
}

export async function setSeasonReward(key, text, points) {
  const { data, error } = await supabase.rpc("admin_set_season_reward", { p_key: key, p_text: cleanOrNull(text), p_points: Math.max(0, Math.min(5000, Math.round(Number(points) || 0))) });
  if (error) throw new Error(withReason("Couldn't save the prize.", error));
  if (data?.status === "finished") throw new Error("That season has ended, so its prize can't change.");
  if (data?.status !== "ok") throw new Error(`Couldn't save the prize. (${String(data?.status || "no answer").replace(/_/g, " ")})`);
}

export async function markPrizeSent(key, userId, sent = true) {
  const { error } = await supabase.rpc("admin_mark_season_prize_sent", { p_key: key, p_user: userId, p_sent: sent });
  if (error) throw new Error(withReason("Couldn't mark the prize.", error));
}

// Check-ins refused as too far from the member's last one (142).
export async function loadCheckinFlags(days = 30) {
  const { data, error } = await supabase.rpc("admin_checkin_flags", { p_days: days });
  if (error) throw new Error(withReason("Couldn't load the flagged check-ins.", error));
  return data || [];
}
