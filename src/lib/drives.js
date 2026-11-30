// Drives (139_drives.sql): the network side. Maths and wording: driveRules.js.
import { supabase } from "./supabase.js";
import { withReason } from "./errors.js";
import { cleanOrNull } from "./clean.js";
import { saveError } from "./driveRules.js";

function need() {
  if (!supabase) throw new Error("Drives need a connection to TUNR.");
}

export async function saveDrive({ vehicleId, startedAt, endedAt, route, title }) {
  need();
  const { data, error } = await supabase.rpc("save_drive", {
    p_vehicle: vehicleId || null,
    p_started: new Date(startedAt).toISOString(),
    p_ended: new Date(endedAt).toISOString(),
    p_route: route,
    p_title: cleanOrNull(title),
  });
  if (error) throw new Error(withReason("Couldn't save the drive.", error));
  if (data?.status !== "ok") throw new Error(saveError(data?.status));
  return data;
}

// The list (no full routes).
export async function loadDrives(limit = 100) {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("drives")
    .select("id, vehicle_id, started_at, ended_at, distance_m, preview, title")
    .order("started_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(withReason("Couldn't load your drives.", error));
  return data || [];
}

export async function loadDrive(id) {
  need();
  const { data, error } = await supabase.from("drives").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(withReason("Couldn't load that drive.", error));
  if (!data) throw new Error("That drive isn't there any more.");
  return data;
}

// Every route, for the map of all your drives.
export async function loadAllRoutes(limit = 300) {
  need();
  const { data, error } = await supabase.from("drives").select("id, route").order("started_at", { ascending: false }).limit(limit);
  if (error) throw new Error(withReason("Couldn't load your drives for the map.", error));
  return (data || []).map((d) => d.route);
}

export async function deleteDrive(id) {
  need();
  const { error } = await supabase.from("drives").delete().eq("id", id);
  if (error) throw new Error(withReason("Couldn't delete that drive.", error));
}

export async function renameDrive(id, title) {
  need();
  const { error } = await supabase.rpc("rename_drive", { p_drive: id, p_title: cleanOrNull(title) || "" });
  if (error) throw new Error(withReason("Couldn't rename that drive.", error));
}

export async function loadDriveStats() {
  need();
  const { data, error } = await supabase.rpc("my_drive_stats");
  if (error) throw new Error(withReason("Couldn't load your drive stats.", error));
  return data || { drives: 0, miles: 0, hours: 0, by_car: [] };
}

export async function loadMilesBoard(period = "month") {
  need();
  const { data, error } = await supabase.rpc("miles_leaderboard", { p_period: period });
  if (error) throw new Error(withReason("Couldn't load the miles leaderboard.", error));
  return data || { rows: [], me: null };
}
