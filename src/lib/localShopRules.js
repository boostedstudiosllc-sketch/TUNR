// Local shops (143_local_shops.sql): words and small rules for the screens.
// No database imports, so tests can load it.

export const SHOP_CATEGORIES = [
  { id: "detailing", label: "Detailing", icon: "🧽" },
  { id: "tint", label: "Window tint", icon: "🕶️" },
  { id: "wraps", label: "Wraps", icon: "🎨" },
  { id: "ppf", label: "Paint protection (PPF)", icon: "🛡️" },
  { id: "tuning", label: "Tuning", icon: "💻" },
  { id: "performance", label: "Performance & parts install", icon: "🔧" },
  { id: "wheels_tires", label: "Wheels & tires", icon: "🛞" },
  { id: "audio", label: "Audio & lighting", icon: "🔊" },
  { id: "body_paint", label: "Body & paint", icon: "🖌️" },
  { id: "other", label: "Other", icon: "🏪" },
];
const BY_ID = Object.fromEntries(SHOP_CATEGORIES.map((c) => [c.id, c]));
export const categoryOf = (id) => BY_ID[id] || BY_ID.other;

export const priceText = (cents) => `$${(Number(cents || 0) / 100).toFixed(Number(cents) % 100 ? 2 : 0)}/month`;

// "Works on Honda, Subaru and Toyota" / "Works on every make".
export function worksOn(makes) {
  const list = Array.isArray(makes) ? makes.filter(Boolean) : [];
  if (!list.length) return "Works on every make";
  if (list.length > 4) return `Works on ${list.slice(0, 3).join(", ")} and ${list.length - 3} more`;
  return `Works on ${list.length === 1 ? list[0] : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`}`;
}

// The makes in your garage, main car first, no repeats.
export function garageMakes(vehicles) {
  const out = [];
  for (const v of [...(vehicles || [])].sort((a, b) => Number(Boolean(b.is_primary)) - Number(Boolean(a.is_primary)))) {
    const m = String(v?.make || "").trim();
    if (m && !out.some((x) => x.toLowerCase() === m.toLowerCase())) out.push(m);
  }
  return out;
}

export const milesText = (miles) => (miles == null ? "" : Number(miles) < 0.95 ? "under 1 mi" : `${Math.round(Number(miles))} mi`);

const ERRORS = {
  not_signed_in: "Sign in to list your shop.",
  unconfirmed: "Confirm your email first. Tap the link we emailed you.",
  closed: "TUNR isn't taking new shops right now. Check back soon.",
  bad_name: "Give the shop's name (2–60 characters, no swear words).",
  bad_category: "Pick what kind of shop it is.",
  bad_address: "Add the shop's street address.",
  bad_city: "Add the city, like \"Marietta, GA\".",
  bad_about: "Keep the about section under 600 characters.",
  bad_deal: "Add a deal for TUNR members (3–60 characters), like \"15% off any tint\".",
  bad_code: "Deal codes are 2–30 letters, numbers, dashes or underscores.",
  bad_banner: "The banner title is 2–60 characters and its line up to 140.",
  bad_link: "Links need to start with https://",
  bad_instagram: "That Instagram handle doesn't look right.",
  bad_phone: "That phone number doesn't look right.",
  bad_logo: "Upload the logo again.",
  bad_pin: "The map pin didn't come through. Try setting it again.",
  bad_make: "Pick makes from the list.",
  paying: "Your listing is still being charged. Cancel it in billing first (it stays up until the paid month ends).",
  not_found: "You don't have a shop listed.",
  no_shop: "Set up your shop page first.",
  not_approved: "Your page needs to be approved before you can pay. We'll alert you.",
  already: "You're already paying for your listing.",
  no_subscription: "There's no card on file for your listing yet.",
  payments_not_set_up: "Payments aren't switched on yet. Try again later.",
  billing_page_not_set_up: "The billing page isn't set up yet. Contact TUNR to change or cancel.",
  stripe_failed: "The payment page didn't open. Try again in a minute.",
};
export const shopError = (code, what = "Couldn't save your shop.") => ERRORS[code] || `${what} (${String(code || "unknown").replace(/_/g, " ")})`;

// Where the owner's page stands, in one line.
export function ownerStatus(mine, now = Date.now()) {
  const s = mine?.shop;
  if (!s) return null;
  const date = (t) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  if (s.status === "pending") return { tone: "wait", text: "⏳ Waiting for review. We check every shop is a real business, usually within a day." };
  if (s.status === "rejected") return { tone: "bad", text: `Needs a change: ${s.review_note || "see the alert we sent"}. Fix it and save to send it back.` };
  if (s.status === "paused") return { tone: "bad", text: `⏸ Paused by TUNR${s.review_note ? `: ${s.review_note}` : ""}. Contact us to sort it out.` };
  if (mine.live) {
    if (s.cancel_at) return { tone: "warn", text: `✅ Live until ${date(s.cancel_at)}, then it ends (you cancelled).` };
    if (s.billing_status === "past_due") return { tone: "warn", text: "⚠️ Live, but your last payment didn't go through. Update your card in billing." };
    if (!mine.paying && s.comp_until && Date.parse(s.comp_until) > now) return { tone: "good", text: `✅ Live, free until ${date(s.comp_until)}.` };
    return { tone: "good", text: s.paid_until ? `✅ Live. Renews ${date(s.paid_until)}.` : "✅ Live." };
  }
  return { tone: "ready", text: "✅ Approved! Start your monthly listing to put it live." };
}

// The owner's numbers for the last 30 days.
export function statsLine(stats, { admin = false } = {}) {
  if (!stats) return "";
  const n = (k) => Number(stats[k] || 0);
  const s = (k, one, many) => `${n(k)} ${n(k) === 1 ? one : many}`;
  if (admin) return `Last 30 days: ${s("views_30", "member viewed", "members viewed")} · ${s("deals_30", "deal open", "deal opens")} · ${s("links_30", "link tap", "link taps")}`;
  return `Last 30 days: ${n("views_30")} member${n("views_30") === 1 ? "" : "s"} viewed your page · ${n("deals_30")} opened your deal · ${n("links_30")} tapped a link`;
}

// Today's shop in the Discover banner (local_shop_banner()).
export function shopSlide(b) {
  if (!b?.id) return null;
  return {
    id: `biz:${b.id}`,
    kicker: b.for_your_car ? "🏪 LOCAL SHOP · FOR YOUR CAR" : "🏪 LOCAL SHOP",
    title: b.banner_title || b.name,
    body: b.banner_body || b.deal_title || "",
    cta: "See the deal",
    link: `biz:${b.id}`,
    theme: "night",
    image: b.logo_url || null,
    fit: "contain", // a logo, not a flyer: show all of it
    auto: true,
  };
}

// Before saving, the same checks the database makes, so the form can point
// at the field. Returns a message or "".
export function formProblem(f) {
  const t = (k) => String(f?.[k] || "").trim();
  if (t("name").length < 2) return ERRORS.bad_name;
  if (!BY_ID[f?.category]) return ERRORS.bad_category;
  if (t("address").length < 5) return ERRORS.bad_address;
  if (t("city").length < 2) return ERRORS.bad_city;
  if (t("deal_title").length < 3 || t("deal_title").length > 60) return ERRORS.bad_deal;
  if (t("deal_code") && !/^[A-Za-z0-9_-]{2,30}$/.test(t("deal_code"))) return ERRORS.bad_code;
  for (const k of ["website", "booking_url"]) if (t(k) && !/^https:\/\/[^\s<>"]+$/.test(t(k))) return ERRORS.bad_link;
  if (t("instagram") && !/^@?[A-Za-z0-9._]{1,30}$/.test(t("instagram"))) return ERRORS.bad_instagram;
  if (t("phone") && !/^[0-9+() .-]{7,20}$/.test(t("phone"))) return ERRORS.bad_phone;
  return "";
}

export const instagramUrl = (h) => (h ? `https://instagram.com/${encodeURIComponent(String(h).replace(/^@/, ""))}` : null);
export const phoneUrl = (p) => (p ? `tel:${String(p).replace(/[^0-9+]/g, "")}` : null);
