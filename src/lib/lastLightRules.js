// Last Light: name cars for today's question; the rarer the answer, the
// further you drive into the sunset. Rules and words shared by the phone
// (LastLight.jsx) and the server (api/_lib/lastLight.js, 158_last_light.sql).

export const MAX_ANSWERS = 5;
export const MAX_MISSES = 3;

// Rarity tiers: what each right answer is worth.
export const TIERS = {
  1: { label: "Everyday", miles: 3, color: "#CBD5E1" },
  2: { label: "Known", miles: 8, color: "#7DD3FC" },
  3: { label: "Rare", miles: 20, color: "#FACC15" },
  4: { label: "Deep cut", miles: 45, color: "#FB923C" },
  5: { label: "Unicorn", miles: 100, color: "#F472B6" },
};
export const milesFor = (tier) => TIERS[tier]?.miles || 0;

// Points for today's drive, once a day (also in 158_last_light.sql).
export const POINTS = [
  [160, 3],
  [70, 2],
  [20, 1],
];
export const pointsFor = (miles) => (POINTS.find(([at]) => miles >= at) || [0, 0])[1];

// The drive: photos from golden hour to the last light (public/game/sunset).
export const STOPS = [
  { at: 0, photo: "01", name: "Golden hour" },
  { at: 5, photo: "02", name: "Sun on the towers" },
  { at: 12, photo: "03", name: "Convoy" },
  { at: 22, photo: "04", name: "Sun's down" },
  { at: 35, photo: "05", name: "Fire in the sky" },
  { at: 50, photo: "06", name: "Rooftop" },
  { at: 70, photo: "07", name: "Lights on" },
  { at: 95, photo: "08", name: "Red sky" },
  { at: 125, photo: "09", name: "Purple rising" },
  { at: 160, photo: "10", name: "Off the exit" },
  { at: 210, photo: "11", name: "Last light" },
];
export const stopFor = (miles) => [...STOPS].reverse().find((s) => miles >= s.at) || STOPS[0];
export const nextStop = (miles) => STOPS.find((s) => s.at > miles) || null;
export const photoUrl = (photo) => `/game/sunset/${photo}.webp`;

// What a drive's answer means, in a few words.
export function answerLine(a) {
  const t = TIERS[a.tier];
  return t ? `${t.label} · +${a.miles} mi` : `+${a.miles} mi`;
}

// Words for the server's error codes.
const ERRORS = {
  not_signed_in: "Sign in to drive today's question.",
  unconfirmed: "Confirm your email to drive today's question.",
  bad_request: "That answer couldn't be read. Try typing it again.",
  not_found: "That question isn't available any more. Start another.",
  rate_limited: "That's a lot of answers in a row. Wait a minute and try again.",
  not_configured: "Last Light isn't set up on the server yet.",
  failed: "TUNR's server is having trouble.",
};
export function lightError(code, what = "Couldn't do that.") {
  return `${what} (${ERRORS[code] || code || "no answer from TUNR"})`;
}
