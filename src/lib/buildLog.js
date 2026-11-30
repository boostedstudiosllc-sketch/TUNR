// Build log (148_build_log.sql): the network side. Words: buildLogRules.js.
import { supabase } from "./supabase.js";
import { withReason } from "./errors.js";
import { logError, parseCost } from "./buildLogRules.js";

export async function loadBuildLog(vehicleId) {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc("build_log_for", { p_vehicle: vehicleId });
  if (error) throw new Error(withReason("Couldn't load the build log.", error));
  return data;
}

export async function saveBuildEntry(vehicleId, f) {
  const { data, error } = await supabase.rpc("save_build_entry", {
    p: {
      id: f.id || null,
      vehicle_id: vehicleId,
      done_on: f.done_on,
      title: f.title,
      category: f.category,
      notes: f.notes || null,
      shop_id: f.shop_id || null,
      shop_name: f.shop_id ? null : f.shop_name || null,
      mileage: f.mileage === "" || f.mileage == null ? null : Number(f.mileage),
      cost_cents: parseCost(f.cost),
      show_cost: Boolean(f.show_cost),
      photo_url: f.photo_url || null,
      add_to_mods: Boolean(f.add_to_mods),
    },
  });
  if (error) throw new Error(withReason("Couldn't save that entry.", error));
  if (data?.status !== "ok") throw new Error(logError(data?.status));
  return data;
}

export async function deleteBuildEntry(id) {
  const { data, error } = await supabase.rpc("delete_build_entry", { p_id: id });
  if (error) throw new Error(withReason("Couldn't delete that entry.", error));
  if (data?.status !== "ok") throw new Error(logError(data?.status, "Couldn't delete that entry."));
}
