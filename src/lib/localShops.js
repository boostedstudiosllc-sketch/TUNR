// Local shops (143_local_shops.sql): the network side. Words and rules:
// localShopRules.js. Screens: LocalShops.jsx, ShopPage.jsx, MyShop.jsx, LocalShopsAdmin.jsx.
import { supabase } from "./supabase.js";
import { withReason, errorReason } from "./errors.js";
import { compressImage } from "./image.js";
import { shopError } from "./localShopRules.js";

export async function loadLocalShops({ lat = null, lng = null, make = null, category = null } = {}) {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc("local_shops_list", { p_lat: lat, p_lng: lng, p_make: make || null, p_category: category || null });
  if (error) throw new Error(withReason("Couldn't load local shops.", error));
  return data || [];
}

export async function loadShopPage(id) {
  const { data, error } = await supabase.rpc("local_shop_page", { p_id: id });
  if (error) throw new Error(withReason("Couldn't open that shop.", error));
  return data;
}

export async function loadShopBanner(make = null) {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc("local_shop_banner", { p_make: make || null });
  if (error) throw new Error(withReason("Couldn't load the shop banner.", error));
  return data;
}

// A view, deal opened or link tapped (signed in only; once a day each).
export async function recordShopEvent(id, kind) {
  const { error } = await supabase.rpc("record_local_shop_event", { p_shop: id, p_kind: kind });
  if (error) throw new Error(withReason("Couldn't count that visit.", error));
}

export async function loadMyShop() {
  const { data, error } = await supabase.rpc("my_local_shop");
  if (error) throw new Error(withReason("Couldn't load your shop.", error));
  return data;
}

export async function saveMyShop(form) {
  const { data, error } = await supabase.rpc("save_local_shop", { p: form });
  if (error) throw new Error(withReason("Couldn't save your shop.", error));
  if (data?.status !== "ok") throw new Error(shopError(data?.status));
  return data;
}

export async function deleteMyShop() {
  const { data, error } = await supabase.rpc("delete_local_shop");
  if (error) throw new Error(withReason("Couldn't remove your shop.", error));
  if (data?.status !== "ok") throw new Error(shopError(data?.status, "Couldn't remove your shop."));
}

// A logo in the shop's own folder of the shop-logos bucket (144: the
// address names the shop, never the owner; storage and the database check).
export async function uploadShopLogo(file, shopId) {
  if (!file?.type?.startsWith("image/")) throw new Error("Pick an image file.");
  let small;
  try {
    small = await compressImage(file, { maxDim: 512 });
  } catch (e) {
    throw new Error(withReason("Couldn't shrink that picture for upload.", e));
  }
  if (small.size > 6 * 1024 * 1024) throw new Error("Image must be under 6MB.");
  const path = `${shopId}/logo-${Date.now()}.jpg`;
  const { error } = await supabase.storage.from("shop-logos").upload(path, small, { cacheControl: "3600", upsert: false, contentType: small.type || "image/jpeg" });
  if (error) throw new Error(withReason("Couldn't upload the logo.", error));
  return supabase.storage.from("shop-logos").getPublicUrl(path).data.publicUrl;
}

// Pay for the listing, or open Stripe's billing page (api/local-shop).
async function billing(action) {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new Error(shopError("not_signed_in"));
  let r, res;
  try {
    r = await fetch("/api/local-shop", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ action }) });
    res = await r.json().catch(() => ({}));
  } catch (e) {
    throw new Error(`Couldn't reach TUNR. (${errorReason(e)})`);
  }
  if (!r.ok || !res.url) throw new Error(shopError(res?.error || `status_${r.status}`, action === "pay" ? "Couldn't open the payment page." : "Couldn't open billing."));
  window.location.href = res.url;
}
export const payForListing = () => billing("pay");
export const manageListing = () => billing("manage");

// ---------- admin ----------
export async function loadShopsAdmin() {
  const { data, error } = await supabase.rpc("admin_local_shops");
  if (error) throw new Error(withReason("Couldn't load local shops.", error));
  return data;
}

export async function reviewShop(id, action, note = null, pin = null) {
  const { data, error } = await supabase.rpc("admin_review_local_shop", { p_id: id, p_action: action, p_note: note || null, p_lat: pin?.lat ?? null, p_lng: pin?.lng ?? null });
  if (error) throw new Error(withReason("Couldn't update that shop.", error));
  if (data?.status !== "ok") throw new Error(ADMIN_ERRORS[data?.status] || `Couldn't update that shop. (${data?.status || "unknown"})`);
}

export async function compShop(id, days) {
  const { data, error } = await supabase.rpc("admin_comp_local_shop", { p_id: id, p_days: days });
  if (error) throw new Error(withReason("Couldn't give free time.", error));
  if (data?.status !== "ok") throw new Error(`Couldn't give free time. (${data?.status || "unknown"})`);
}

export async function setShopPlan(priceCents, open) {
  const { data, error } = await supabase.rpc("admin_set_local_shop_plan", { p_price_cents: priceCents, p_open: open });
  if (error) throw new Error(withReason("Couldn't save the price.", error));
  if (data?.status !== "ok") throw new Error(data?.status === "bad_price" ? "The price must be between $5 and $1,000." : `Couldn't save the price. (${data?.status || "unknown"})`);
}

const ADMIN_ERRORS = {
  no_pin: "Set a map pin first: type the coordinates (lat, lng) above APPROVE, or tap FIND to look up the address.",
  note_needed: "Say what needs changing; the owner sees it.",
  paying: "They're paying: pause it instead, and cancel the subscription in Stripe if needed.",
  bad_pin: "Those coordinates don't look right.",
  not_paused: "It isn't paused.",
  not_found: "That shop is gone.",
};
