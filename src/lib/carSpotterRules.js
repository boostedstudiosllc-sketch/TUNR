// Car spotter (157): words for the screen. No database imports, so tests can load it.

// The extra photo to take, in plain words: [short, how].
export const VIEW_TEXT = {
  front: ["the front", "Straight on, so the grille, headlights and front badge are in the shot."],
  rear: ["the back", "Straight on, so the taillights, badges and exhaust are in the shot."],
  side: ["the side", "The whole car side-on, wheels to roofline."],
  front_three_quarter: ["a front corner", "From a front corner, so the front and the side both show."],
  rear_three_quarter: ["a back corner", "From a back corner, so the back and the side both show."],
  badge: ["a badge up close", "Close up on the model or trim badge (usually on the back)."],
  wheels: ["a wheel up close", "One wheel and brake up close."],
  interior: ["the inside", "Through the window: the dash, steering wheel and gear shifter."],
  engine: ["the engine", "The engine bay, if the hood's open at a meet."],
};

export function viewAsk(car) {
  const v = VIEW_TEXT[car?.next_view];
  if (!v) return null;
  return { title: `Take one of ${v[0]}`, how: v[1], why: car.next_view_reason || "" };
}

// "2015–2021" / "2019" / "".
export function yearsText(car) {
  const a = car?.year_from;
  const b = car?.year_to;
  if (a && b) return a === b ? String(a) : `${a}–${b}`;
  return a || b ? String(a || b) : "";
}

// "Subaru WRX STI"
export const carName = (car) => [car?.make, car?.model].filter(Boolean).join(" ") || "Unknown car";

export function sureText(confidence) {
  const c = Number(confidence) || 0;
  if (c >= 85) return "Pretty sure";
  if (c >= 60) return "Probably";
  if (c >= 35) return "Not sure";
  return "Just a guess";
}

// What "Add to my garage" fills in: the year only when the photos pin it down.
export function garagePrefill(car, photoUrl = "", userId = "") {
  if (!car?.is_car || !car.make) return null;
  const p = { make: car.make, model: car.model || "", year: car.year_from && car.year_from === car.year_to ? car.year_from : "" };
  if (prefillPhoto(photoUrl, userId)) p.photoUrl = photoUrl;
  return p;
}

// The photo a spotter scan hands the garage: only one of our own garage
// uploads (vehicle-photos bucket, plates already blurred), never any link.
// Same rule the database holds the cover photo to (vehicle_photo_ok, 111/172):
// this kind of Supabase host, and the member's own folder when we know it.
export function prefillPhoto(url, userId = "") {
  if (typeof url !== "string" || url.length > 500) return false;
  const m = /^(?:https:\/\/[a-z0-9]{20}\.supabase\.co|http:\/\/(?:127\.0\.0\.1|localhost):\d+)\/storage\/v1\/object\/public\/vehicle-photos\/([A-Za-z0-9-]+)\/[A-Za-z0-9._-]+$/.exec(url);
  return !!m && (!userId || m[1] === userId);
}

const ERRORS = {
  not_signed_in: "Sign in to use the car spotter.",
  unconfirmed: "Confirm your email first. Tap the link we emailed you.",
  rate_limited: "That's a lot of cars! You can check 12 an hour and 40 a day. Try again a bit later.",
  bad_image: "That photo didn't come through. Try another one (JPEG or PNG).",
  bad_request: "That photo didn't come through. Try again.",
  unreadable: "Couldn't make out a car in that photo. Try a clearer one in better light.",
  busy: "The car spotter is busy right now. Try again in a minute.",
  not_configured: "The car spotter isn't switched on yet.",
  bad_key: "The car spotter is switched off for now. (TUNR's server is having trouble) Try again later.",
  no_model: "The car spotter is switched off for now. (TUNR's server is having trouble) Try again later.",
  ai_failed: "Couldn't check that car. (the answer didn't come through) Try again.",
  log_failed: "Couldn't check that car. (TUNR's server is having trouble) Try again in a minute.",
  status_413: "Those photos are too big to check together. Tap RESET and try again.",
};
export const spotError = (code, what = "Couldn't check that car.") => ERRORS[code] || `${what} (${String(code || "unknown").replace(/_/g, " ")})`;

export const MAX_PHOTOS = 3;
// Each photo, after the phone shrinks it: three have to fit in one request
// (Vercel takes 4.5 MB, and base64 adds a third). api/_routes/identify-car.js agrees.
export const MAX_PHOTO_BYTES = 1024 * 1024;

// The spotter's make as it's spelled in the garage's list ("subaru" →
// "Subaru", "Chevy" → "Chevrolet"), or "" to pick it by hand.
const MAKE_ALIASES = { chevy: "chevrolet", vw: "volkswagen", mercedes: "mercedesbenz", benz: "mercedesbenz", rollsroyce: "rollsroyce" };
const makeKey = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
export function matchMake(name, makes = []) {
  const key = MAKE_ALIASES[makeKey(name)] || makeKey(name);
  return (key && makes.find((m) => makeKey(m) === key)) || "";
}
// Where "Add to my garage" leaves the car for Garage.jsx to pick up.
export const GARAGE_PREFILL = "tunr.garage.prefill";
