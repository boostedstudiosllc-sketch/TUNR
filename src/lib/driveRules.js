// Drives (139_drives.sql): the maths, with no network, so it's unit-tested
// (test/drives.test.js). Points are [lat, lng]. Speed is never kept: a
// route is only its shape.

const R = 6371008.8; // metres
const rad = (d) => (d * Math.PI) / 180;

export function metresBetween(a, b) {
  const dLat = rad(b[0] - a[0]);
  const dLng = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function routeMetres(route) {
  let m = 0;
  for (let i = 1; i < route.length; i++) m += metresBetween(route[i - 1], route[i]);
  return m;
}

// Whether a GPS fix belongs in the drive. fix: { lat, lng, accuracy, at (ms) }.
// Skips blurry fixes, fixes that barely moved (standing still), and jumps
// no car could make (a bad fix), without keeping how fast anyone went.
export function keepFix(prev, fix) {
  if (!fix || !Number.isFinite(fix.lat) || !Number.isFinite(fix.lng)) return false;
  if (fix.accuracy != null && fix.accuracy > 50) return false;
  if (!prev) return true;
  const d = metresBetween([prev.lat, prev.lng], [fix.lat, fix.lng]);
  if (d < 12) return false;
  const secs = Math.max(0.5, (fix.at - prev.at) / 1000);
  return d / secs <= 75; // about 170 mph: past that it's a GPS jump
}

// Thin a route to its shape (Ramer–Douglas–Peucker), within `tolerance`
// metres, keeping the ends. Then at most `max` points.
export function simplify(route, tolerance = 8, max = 2500) {
  if (route.length <= 2) return route.slice();
  const lat0 = rad(route[0][0]);
  const xy = route.map(([la, ln]) => [rad(ln) * Math.cos(lat0) * R, rad(la) * R]);
  const keep = new Uint8Array(route.length);
  keep[0] = keep[route.length - 1] = 1;
  const stack = [[0, route.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = xy[a];
    const [bx, by] = xy[b];
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy) || 1;
    let far = -1;
    let farD = 0;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * xy[i][0] - dx * xy[i][1] + bx * ay - by * ax) / len;
      if (d > farD) (farD = d), (far = i);
    }
    if (far > 0 && farD > tolerance) {
      keep[far] = 1;
      stack.push([a, far], [far, b]);
    }
  }
  let out = route.filter((_, i) => keep[i]);
  if (out.length > max) {
    const step = out.length / max;
    out = Array.from({ length: max - 1 }, (_, i) => out[Math.floor(i * step)]).concat([out[out.length - 1]]);
  }
  return out.map(([la, ln]) => [Math.round(la * 1e5) / 1e5, Math.round(ln * 1e5) / 1e5]);
}

// For sharing: drop the first and last `metres` so a picture never shows
// where someone lives or works. Cut until the route is `metres` away from
// the start (and end) as the crow flies, not just along the road, so
// doubling back past home or looping the block before parking is cut too.
export function trimEnds(route, metres = 400) {
  if (route.length < 3) return [];
  const first = route[0];
  const last = route[route.length - 1];
  const far = (p) => metresBetween(first, p) >= metres && metresBetween(last, p) >= metres;
  const start = route.findIndex(far);
  let end = route.length - 1;
  while (end > start && !far(route[end])) end--;
  return start >= 0 && start < end ? route.slice(start, end + 1) : [];
}

// A point part way along a route (0–1 of its length), for the replay.
export function pointAlong(route, t) {
  if (!route.length) return null;
  if (route.length === 1 || t <= 0) return { lat: route[0][0], lng: route[0][1], heading: headingOf(route[0], route[1] || route[0]) };
  const total = routeMetres(route);
  let goal = Math.min(1, t) * total;
  for (let i = 1; i < route.length; i++) {
    const seg = metresBetween(route[i - 1], route[i]);
    if (goal <= seg || i === route.length - 1) {
      const f = seg ? Math.min(1, goal / seg) : 0;
      const [a, b] = [route[i - 1], route[i]];
      return { lat: a[0] + (b[0] - a[0]) * f, lng: a[1] + (b[1] - a[1]) * f, heading: headingOf(a, b) };
    }
    goal -= seg;
  }
  const last = route[route.length - 1];
  return { lat: last[0], lng: last[1], heading: 0 };
}

export function headingOf(a, b) {
  const y = Math.sin(rad(b[1] - a[1])) * Math.cos(rad(b[0]));
  const x = Math.cos(rad(a[0])) * Math.sin(rad(b[0])) - Math.sin(rad(a[0])) * Math.cos(rad(b[0])) * Math.cos(rad(b[1] - a[1]));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

// Fit routes into a w×h box (for the drawings and the share card).
// → { project([lat, lng]) → [x, y] } or null for nothing to draw.
export function frame(routes, w, h, pad = 10) {
  const pts = routes.flat();
  if (!pts.length) return null;
  const lat0 = rad(pts.reduce((s, p) => s + p[0], 0) / pts.length);
  const xs = pts.map((p) => p[1] * Math.cos(lat0));
  const ys = pts.map((p) => p[0]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const span = Math.max(maxX - minX, maxY - minY, 1e-4);
  const s = Math.min((w - pad * 2) / Math.max(maxX - minX, span * 0.02), (h - pad * 2) / Math.max(maxY - minY, span * 0.02));
  const ox = (w - (maxX - minX) * s) / 2;
  const oy = (h - (maxY - minY) * s) / 2;
  return { project: (p) => [ox + (p[1] * Math.cos(lat0) - minX) * s, h - (oy + (p[0] - minY) * s)] };
}

export const miles = (m) => m / 1609.344;
export const milesText = (m) => {
  const mi = miles(m);
  return `${mi < 99.95 ? mi.toFixed(1) : Math.round(mi).toLocaleString("en-US")} mi`;
};
export function durationText(ms) {
  const mins = Math.max(0, Math.round(ms / 60000));
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  return `${h}h ${String(mins % 60).padStart(2, "0")}m`;
}
// "Aug 27 · 10:10 PM – 10:18 PM"
export function whenText(startIso, endIso) {
  const tz = { timeZone: "America/New_York" };
  const day = new Date(startIso).toLocaleDateString("en-US", { month: "short", day: "numeric", ...tz });
  const t = (iso) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", ...tz });
  return `${day} · ${t(startIso)} – ${t(endIso)}`;
}

// Your miles and hours, put in Georgia terms.
const MILE_FACTS = [
  [2.54, "laps of Road Atlanta"],
  [64, "loops of I-285"],
  [250, "trips from Atlanta to Savannah"],
  [2800, "drives across the country"],
  [24901, "trips around the Earth"],
];
const HOUR_FACTS = [
  [10, "Petit Le Mans races"],
  [24, "full days behind the wheel"],
];
// Up to 3 mile comparisons (the biggest that still make sense) and 1 for hours.
export function funFacts(totalMiles, totalHours) {
  const fmt = (n) => (n >= 10 ? Math.round(n).toLocaleString("en-US") : n.toFixed(1));
  const milesOut = MILE_FACTS.map(([each, what]) => [totalMiles / each, what])
    .filter(([n]) => n >= 0.3 && n < 2000)
    .slice(-3)
    .map(([n, what]) => `${fmt(n)}× ${what}`);
  const hours = HOUR_FACTS.map(([each, what]) => [totalHours / each, what]).filter(([n]) => n >= 0.5);
  const hoursOut = hours.length ? [`${fmt(hours[hours.length - 1][0])}× ${hours[hours.length - 1][1]}`] : [];
  return [...milesOut, ...hoursOut];
}

const SAVE_ERRORS = {
  not_signed_in: "Sign in to save drives.",
  bad_route: "That route didn't come through right, so it wasn't saved.",
  not_your_car: "Pick one of your own cars.",
  bad_times: "That drive's times don't add up (a drive is 1 minute to 12 hours, saved within 2 days).",
  too_short: "That was under 0.2 miles, so it isn't saved as a drive.",
  not_a_drive: "That route jumps too far, too fast, to be a real drive (usually a GPS glitch), so it wasn't saved.",
  overlaps: "You already have a drive saved for that time.",
  rate_limit: "That's 30 drives today, the limit. Try again tomorrow.",
  too_many_miles: "That would make over 1,000 miles in 24 hours, so it wasn't saved. Something looks off with the route.",
};
export const saveError = (status) => SAVE_ERRORS[status] || `Couldn't save the drive. (${String(status || "no answer").replace(/_/g, " ")})`;

// A drive in progress kept on the phone (DriveRecorder.jsx): only brought
// back for the account that recorded it, and only for 12 hours, so someone
// else signing in on the same phone never sees where it started.
export function resumableDrive(saved, userId, now = Date.now()) {
  if (!saved || !userId || saved.userId !== userId) return null;
  return now - saved.startedAt < 12 * 3600e3 ? saved : null;
}
