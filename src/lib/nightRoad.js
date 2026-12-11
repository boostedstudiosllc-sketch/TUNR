// The welcome screen's night road (Welcome.jsx). With "Headlights that
// follow you" on (170), the car steers toward your finger and its beams
// light the road where you point. Pure maths here so it can be tested.

// How far the car may steer off centre: a bit over a quarter of the width.
export const STEER_LIMIT = 0.28;

// Where the car heads for a finger at x (canvas pixels): an offset from the
// centre, kept inside the road.
export function steerTarget(x, width) {
  if (!Number.isFinite(x) || !(width > 0)) return 0;
  const off = x - width / 2;
  const lim = width * STEER_LIMIT;
  return Math.max(-lim, Math.min(lim, off));
}

// Glide toward the target instead of jumping; the same speed on any frame rate.
export function glide(current, target, dtSeconds, rate = 6) {
  const dt = Math.max(0, Math.min(0.1, dtSeconds || 0));
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

// Back to the idle sway once the finger has been gone this long.
export const IDLE_AFTER_MS = 2500;
export const isIdle = (lastMoveAt, now) => !lastMoveAt || now - lastMoveAt > IDLE_AFTER_MS;
