// Who may start a scheduled job (api/_routes/daily.js, reminders.js,
// instagram-sync.js).
//
// With CRON_SECRET set in Vercel, Vercel Cron sends "Authorization: Bearer
// <CRON_SECRET>" and nothing else gets in. The secret is compared in
// constant time (both sides hashed first, so even the length isn't timed).
// Without CRON_SECRET the address is open to anyone, so the database's
// limiter (recovery_take, 163) allows a few runs an hour and turns the rest
// away with cron_too_soon: the daily schedule still runs, a script calling it
// in a loop doesn't. Setting CRON_SECRET is still the fix (docs/DEVELOPER_HANDOFF.md).

import { createHash, timingSafeEqual } from "node:crypto";

const digest = (s) => createHash("sha256").update(String(s)).digest();

// The same non-empty secret, compared in constant time.
export function sameSecret(given, expected) {
  if (typeof given !== "string" || typeof expected !== "string" || !given || !expected) return false;
  return timingSafeEqual(digest(given), digest(expected));
}

export const bearerOf = (req) => String(req?.headers?.authorization || "").replace(/^Bearer\s+/i, "");

export const OPEN_RUNS_PER_HOUR = 4;

// → { ok: true } or { ok: false, status, error }. `take(key, max, minutes)`
// is the database limiter; it's only asked when there's no secret.
export async function cronGate(req, env, take, job = "job") {
  if (env.CRON_SECRET) {
    return sameSecret(bearerOf(req), env.CRON_SECRET) ? { ok: true } : { ok: false, status: 401, error: "bad_cron_secret" };
  }
  return (await take(`cron-open:${job}`, OPEN_RUNS_PER_HOUR, 60)) ? { ok: true } : { ok: false, status: 429, error: "cron_too_soon" };
}

// The limiter, through the service key.
export const serviceTake = (service) => (key, max, minutes) =>
  service.rest("/rest/v1/rpc/recovery_take", { method: "POST", body: JSON.stringify({ p_key: key, p_max: max, p_minutes: minutes }) });
