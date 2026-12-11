// Feature switches (166_feature_flags.sql): every feature an admin can turn
// off, what turning it off hides, and the "core only" preset. A feature with
// no saved switch is on. Turning one off only hides it; nothing is deleted.

export const FEATURES = [
  // Community
  { key: "linkups", group: "COMMUNITY", name: "Linkups", hides: "Community → Linkups and linkups on the map" },
  { key: "forums", group: "COMMUNITY", name: "Forums", hides: "Community → Forums" },
  { key: "clubs", group: "COMMUNITY", name: "Clubs", hides: "Community → Clubs and the Clubs tab on profiles" },
  { key: "parts", group: "COMMUNITY", name: "Parts marketplace", hides: "Community → Parts" },
  // Social
  // Key stays "flicks" (the feature's old name) so a saved switch keeps working.
  { key: "flicks", group: "SOCIAL", name: "Stories", hides: "The row of stories on Discover and the ring round profile photos" },
  { key: "notes", group: "SOCIAL", name: "Notes", hides: "The note bubble above profile photos" },
  { key: "messages", group: "SOCIAL", name: "Messages", hides: "The ✉️ in the top bar, MESSAGE on profiles and story replies" },
  // Meets and map
  { key: "convoy", group: "MEETS AND MAP", name: "Convoy", hides: "Starting or joining a convoy" },
  { key: "photo_spots", group: "MEETS AND MAP", name: "Photo spots", hides: "Photo spots on the map" },
  { key: "parked_car", group: "MEETS AND MAP", name: "Where I parked", hides: "The P button in the top bar" },
  { key: "tickets", group: "MEETS AND MAP", name: "Tickets", hides: "Buying tickets on meets" },
  { key: "promote", group: "MEETS AND MAP", name: "Promote a meet", hides: "PROMOTE on hosts' meets" },
  // Points and games
  { key: "checklist", group: "POINTS AND GAMES", name: "Checklist", hides: "The 📋 in the top bar" },
  { key: "pit_stop", group: "POINTS AND GAMES", name: "Daily Pit Stop", hides: "The daily check-in pop-up" },
  { key: "arcade", group: "POINTS AND GAMES", name: "Arcade", hides: "All the games in Perks" },
  { key: "seasons", group: "POINTS AND GAMES", name: "Seasons", hides: "The season card in Perks" },
  { key: "tunr_tuesdays", group: "POINTS AND GAMES", name: "TUNR Tuesdays", hides: "The TUNR Tuesdays card in Perks" },
  // Shop and money
  { key: "membership", group: "SHOP AND MONEY", name: "TUNR+", hides: "Joining TUNR+ (members keep what they paid for)" },
  { key: "merch", group: "SHOP AND MONEY", name: "Merch shop", hides: "The TUNR merch shop" },
  { key: "local_shops", group: "SHOP AND MONEY", name: "Local shops", hides: "Local shops in Perks and listing your shop" },
  // Profile
  { key: "drives", group: "PROFILE", name: "Drives", hides: "The Drives tab on profiles" },
  { key: "wrapped", group: "PROFILE", name: "Year in review", hides: "TUNR Wrapped" },
  // Everything else
  { key: "home_slides", group: "EVERYTHING ELSE", name: "Discover banner", hides: "The sliding banner at the top of Discover" },
  { key: "car_spotter", group: "EVERYTHING ELSE", name: "Car spotter", hides: "Naming a car from a photo" },
  { key: "help_chat", group: "EVERYTHING ELSE", name: "Ask TUNR (help chat)", hides: "The help chat (the written Help guide stays)" },
  // Effects (170): start at ADMINS so they can be tried before members see them.
  { key: "meet_heatmap", group: "EFFECTS", name: "Meet heat map", hides: "The 🔥 hot spots glow on the Map, where meets bunch up", preview: false },
  { key: "headlights", group: "EFFECTS", name: "Headlights that follow you", hides: "On the welcome screen, the car's beams follow your finger", preview: true },
  { key: "dash_intro", group: "EFFECTS", name: "Dashboard zoom intro", hides: "First open: a car's dash screen lights up with TUNR and zooms in (once, skippable)", preview: true },
];
export const FEATURE_KEYS = FEATURES.map((f) => f.key);
export const FEATURE_GROUPS = [...new Set(FEATURES.map((f) => f.group))];

// What stays on in "core only": finding meets, posting them, profiles,
// garages, following and alerts aren't switchable at all.
export const CORE_ON = ["linkups", "tickets", "promote", "parked_car"];

// Rollout stages (168), in order. "admins": only admins see it, to try it
// first. A percent: admins plus that share of signed-in members. "everyone": all.
export const STAGES = [
  { id: "off", label: "OFF", says: "off" },
  { id: "admins", label: "ADMINS", says: "just admins" },
  { id: "10", label: "10%", says: "10% of members" },
  { id: "25", label: "25%", says: "25% of members" },
  { id: "50", label: "50%", says: "half of members" },
  { id: "everyone", label: "ALL", says: "everyone" },
];

// A saved row's stage. No row = everyone.
export function stageOf(row) {
  if (!row || row.audience == null) return row && row.enabled === false ? "off" : "everyone";
  if (row.enabled === false) return "off";
  if (row.audience === "admins") return "admins";
  if (row.audience === "some" && row.percent < 100) return String(row.percent);
  return "everyone";
}

// The row to save for a stage.
export function rowFor(id, stage) {
  if (stage === "off") return { id, enabled: false, audience: "everyone", percent: 100 };
  if (stage === "admins") return { id, enabled: true, audience: "admins", percent: 100 };
  const pct = Number(stage);
  if (pct > 0 && pct < 100) return { id, enabled: true, audience: "some", percent: Math.round(pct) };
  return { id, enabled: true, audience: "everyone", percent: 100 };
}

// Where a member falls for a feature, 0–99. The same every time (so a
// rollout only grows), and different per feature (so it's not always the
// same people trying everything first).
export function bucket(userId, key) {
  let h = 2166136261;
  for (const ch of `${key}:${userId}`) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h % 100;
}

// Does this person see the feature? viewer: { id, isAdmin } or null (signed out).
export function isOnFor(row, viewer) {
  const stage = stageOf(row);
  if (stage === "everyone") return true;
  if (stage === "off") return false;
  if (viewer?.isAdmin) return true;
  if (stage === "admins" || !viewer?.id) return false;
  return bucket(viewer.id, row.id) < Number(stage);
}

// Saved rows → { key: true/false } for every feature, for this viewer (unsaved = on).
export function flagsFrom(rows, viewer = null) {
  const out = Object.fromEntries(FEATURE_KEYS.map((k) => [k, true]));
  for (const r of rows || []) if (r && r.id in out) out[r.id] = isOnFor(r, viewer);
  return out;
}

// What a failed save says (the reason is added after it).
export const saveFailMessage = (count) => (count > 1 ? "Couldn't change who sees those features." : "Couldn't change who sees that feature.");

// { key: stage } for the admin screen.
export function stagesFrom(rows) {
  const out = Object.fromEntries(FEATURE_KEYS.map((k) => [k, "everyone"]));
  for (const r of rows || []) if (r && r.id in out) out[r.id] = stageOf(r);
  return out;
}

// The rows to save for "core only": everything off except CORE_ON.
export function corePreset() {
  return FEATURE_KEYS.map((id) => rowFor(id, CORE_ON.includes(id) ? "everyone" : "off"));
}

// Keep the options whose feature is on (options without a feature always stay).
// e.g. Community's sections, or profile tabs: [{ id, feature? }]
export function onlyOn(options, flags, featureOf = (o) => o.feature) {
  return options.filter((o) => {
    const f = featureOf(o);
    return !f || flags?.[f] !== false;
  });
}

export const offCount = (flags) => FEATURE_KEYS.filter((k) => flags?.[k] === false).length;

// Which feature a link inside TUNR belongs to ("linkup:12", "open:shop",
// "dm:requests", "play:rush"), so alerts, banners and buttons can't open a
// switched-off feature. null: not switchable.
const LINK_FEATURE = {
  linkup: "linkups",
  shout: "linkups",
  forum: "forums",
  post: "forums",
  club: "clubs",
  listing: "parts",
  "listing-chat": "parts",
  "listing-fit": "parts",
  dm: "messages",
  convoy: "convoy",
  biz: "local_shops",
  play: "arcade",
};
const OPEN_FEATURE = {
  "photo-spots": "photo_spots",
  pitstop: "pit_stop",
  membership: "membership",
  shop: "merch",
  help: "help_chat",
  seasons: "seasons",
  "my-shop": "local_shops",
  shops: "local_shops",
  "car-spotter": "car_spotter",
};
export function linkFeature(link) {
  const [type, id] = String(link || "").split(":");
  if (type === "open") return OPEN_FEATURE[id] || null;
  return LINK_FEATURE[type] || null;
}
export const OFF_MESSAGE = "That part of TUNR is switched off for now.";
