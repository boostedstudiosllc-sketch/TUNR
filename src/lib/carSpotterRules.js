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
export function garagePrefill(car) {
  if (!car?.is_car || !car.make) return null;
  return { make: car.make, model: car.model || "", year: car.year_from && car.year_from === car.year_to ? car.year_from : "" };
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
};
export const spotError = (code, what = "Couldn't check that car.") => ERRORS[code] || `${what} (${String(code || "unknown").replace(/_/g, " ")})`;

export const MAX_PHOTOS = 3;
// Where "Add to my garage" leaves the car for Garage.jsx to pick up.
export const GARAGE_PREFILL = "tunr.garage.prefill";
