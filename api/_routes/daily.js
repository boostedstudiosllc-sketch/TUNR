// GET /api/daily — Vercel Cron, each morning (vercel.json). Three jobs:
//   1. meet-day reminders (api/_routes/reminders.js)
//   2. confirm-later email: first emails that didn't send, day-3 reminders,
//      and removing accounts still unconfirmed past their date
//   3. on Saturdays, "keep your streak alive" for streaks with no check-in
//      yet this week (queue_streak_reminders, 054)
//   4. meet awards: tell the winners of any vote that closed (127)
//   5. Boost Day (132): Sunday picks next week's day; the morning alert
// then delivers any alerts that queued. If CRON_SECRET is set in Vercel,
// only Vercel Cron can start it; without it, anyone, but 4 runs an hour at
// most (cron_too_soon, api/_lib/cron.js).

import { createPushService } from "../_lib/push.js";
import { cronGate, serviceTake } from "../_lib/cron.js";
import { refundCancelledTickets } from "./tickets.js";
import { createAccounts } from "../_lib/accounts.js";
import { queueMeetReminders } from "./reminders.js";
import { cleanExpiredStories } from "../_lib/stories.js";

// Boost Day (132): on Sundays (Atlanta time) pick next week's day; every
// day, send the morning alert if today is it (the database does it once).
export async function runBoost(service, now = new Date()) {
  const out = {};
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" }).format(now);
  if (weekday === "Sun") {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(now); // YYYY-MM-DD
    const monday = new Date(`${today}T12:00:00Z`);
    monday.setUTCDate(monday.getUTCDate() + 1);
    const r = await service.rest("/rest/v1/rpc/pick_boost_day", { method: "POST", body: JSON.stringify({ p_monday: monday.toISOString().slice(0, 10) }) });
    // Only whether it worked: the day stays secret until it comes (admins see it in the app).
    out.picked = { status: r?.status || "unknown" };
  }
  out.alerted = await service.rest("/rest/v1/rpc/boost_morning_alerts", { method: "POST", body: "{}" });
  return out;
}

// Saturdays (Atlanta time) only: the weekend is the last chance to keep a
// streak. Returns how many were queued, or null on other days.
export async function queueStreakReminders(service, now = new Date()) {
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" }).format(now);
  if (weekday !== "Sat") return null;
  return service.rest("/rest/v1/rpc/queue_streak_reminders", { method: "POST", body: "{}" });
}

export function createHandler({ env = process.env, fetchImpl = fetch, webpushImpl, now = () => new Date() } = {}) {
  return async function handler(req, res) {
    const service = createPushService({ env, fetchImpl, ...(webpushImpl ? { webpushImpl } : {}) });
    // Only Vercel Cron (CRON_SECRET), or without it a few runs an hour (api/_lib/cron.js).
    if (env.CRON_SECRET || !service.config.error) {
      let gate;
      try {
        gate = await cronGate(req, env, serviceTake(service), "daily");
      } catch (e) {
        return res.status(502).json({ error: "cron_check_failed", detail: String(e?.message || e).slice(0, 200) });
      }
      if (!gate.ok) return res.status(gate.status).json({ error: gate.error });
    }
    if (service.config.error) {
      return res.status(503).json({ error: service.config.error, detail: service.config.detail });
    }
    const out = {};
    try {
      out.reminders = await queueMeetReminders(service, now(), fetchImpl);
    } catch (e) {
      out.remindersError = String(e?.message || e).slice(0, 200);
    }
    try {
      const sent = await queueStreakReminders(service, now());
      if (sent !== null) out.streakReminders = sent;
    } catch (e) {
      out.streaksError = String(e?.message || e).slice(0, 200);
    }
    try {
      out.boost = await runBoost(service, now());
    } catch (e) {
      out.boostError = String(e?.message || e).slice(0, 200);
    }
    try {
      // Meet awards (127): announce winners of any vote that closed.
      out.awardsAnnounced = await service.rest("/rest/v1/rpc/finish_all_meet_awards", { method: "POST", body: "{}" });
    } catch (e) {
      out.awardsError = String(e?.message || e).slice(0, 200);
    }
    try {
      // Seasons (141): crown the winners of a season that just ended.
      out.seasonWinners = await service.rest("/rest/v1/rpc/finish_seasons", { method: "POST", body: "{}" });
    } catch (e) {
      out.seasonsError = String(e?.message || e).slice(0, 200);
    }
    try {
      // Comeback nudges (136): queue today's, each for a random afternoon time.
      out.comebackQueued = await service.rest("/rest/v1/rpc/queue_comeback_nudges", { method: "POST", body: "{}" });
      out.comebackSent = await service.rest("/rest/v1/rpc/release_comeback_nudges", { method: "POST", body: "{}" });
    } catch (e) {
      out.comebackError = String(e?.message || e).slice(0, 200);
    }
    try {
      // Weekly digest (149): Thursdays only (the database checks the day).
      out.digests = await service.rest("/rest/v1/rpc/send_weekly_digests", { method: "POST", body: "{}" });
    } catch (e) {
      out.digestsError = String(e?.message || e).slice(0, 200);
    }
    try {
      // Meet recaps (147): last night's meets, to everyone who checked in.
      out.recaps = await service.rest("/rest/v1/rpc/queue_meet_recaps", { method: "POST", body: "{}" });
    } catch (e) {
      out.recapsError = String(e?.message || e).slice(0, 200);
    }
    try {
      // Tickets (145): refund everyone for meets that were cancelled or taken down.
      out.ticketRefunds = await refundCancelledTickets(service, { env, fetchImpl });
    } catch (e) {
      out.ticketRefundsError = String(e?.message || e).slice(0, 200);
    }
    try {
      // Stories (161): delete photos and stories past their 24 hours.
      out.storiesCleared = await cleanExpiredStories(service);
    } catch (e) {
      out.storiesError = String(e?.message || e).slice(0, 200);
    }
    try {
      out.accounts = await createAccounts(service, { now }).runDaily();
    } catch (e) {
      out.accountsError = String(e?.message || e).slice(0, 200);
    }
    try {
      out.delivered = await service.flush();
    } catch (e) {
      out.deliveryError = String(e?.message || e).slice(0, 200);
    }
    const failed = out.remindersError || out.streaksError || out.accountsError || out.deliveryError;
    if (failed) console.error("daily", out);
    return res.status(failed ? 502 : 200).json(out);
  };
}

export default createHandler();
