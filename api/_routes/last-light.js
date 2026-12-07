// POST /api/last-light  { action, … }   (Authorization: Bearer <session> for today's drive)
//
// Last Light (158_last_light.sql): name cars for today's question, rarer
// answers drive further. The answers stay here; the phone sends what was
// typed and gets back what it matched.
//
//   today                   → { day, question, run | null, end? }
//   answer  { text }        → { status: ok | repeat | done, matched | null, run, end? }
//   park                    → { status, run, end }
//   practice { skip: [id] } → { question }               (no sign-in, no points;
//                                                         never today's or tomorrow's)
//   check   { id, text }    → { matched | null }         (practice)
//   reveal  { id, keys }    → { missed }                 (practice, at the end)
//
// Errors: not_signed_in (401), bad_request (400), not_found (404),
// not_configured (503), failed (502, `detail` says why).

import { createPushService } from "../_lib/push.js";
import { BANK, questionFor, questionById, matchAnswer, shown, asked, rarestMissed } from "../_lib/lastLight.js";

export const atlDay = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(now);

export function createHandler({ env = process.env, fetchImpl = fetch, now = () => new Date() } = {}) {
  return async function handler(req, res) {
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return res.status(405).json({ error: "method_not_allowed" });
    }
    const parsed = typeof req.body === "string" ? safeJson(req.body) : req.body;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return res.status(400).json({ error: "bad_request" });
    const body = parsed;
    const action = String(body.action || "");
    const day = atlDay(now());
    const today = questionFor(day);
    // Practice never touches today's question, nor tomorrow's: at midnight
    // Atlanta time it becomes today's, answers and all.
    const tomorrow = questionFor(atlDay(new Date(Date.parse(`${day}T12:00:00Z`) + 86400000)));
    const live = new Set([today.id, tomorrow.id]);
    const strings = (list, n) => (Array.isArray(list) ? list.slice(0, n).filter((s) => typeof s === "string") : []);

    // Practice: any question but today's and tomorrow's, nothing saved.
    if (action === "practice") {
      const skip = new Set([...live, ...strings(body.skip, BANK.length)]);
      let pool = BANK.filter((q) => !skip.has(q.id));
      if (!pool.length) pool = BANK.filter((q) => !live.has(q.id));
      return res.status(200).json({ question: asked(pool[Math.floor(Math.random() * pool.length)]) });
    }
    if (action === "check" || action === "reveal") {
      const q = questionById(String(body.id || ""));
      if (!q || live.has(q.id)) return res.status(404).json({ error: "not_found" });
      if (action === "check") {
        if (typeof body.text !== "string" || body.text.length > 60) return res.status(400).json({ error: "bad_request" });
        const a = matchAnswer(q, body.text);
        return res.status(200).json({ matched: a ? shown(a) : null });
      }
      const keys = strings(body.keys, 10);
      return res.status(200).json({ missed: rarestMissed(q, keys, 6, String(Math.random())) });
    }
    if (!["today", "answer", "park"].includes(action)) return res.status(400).json({ error: "bad_request" });

    // Today's drive: signed in, recorded by the database as the server.
    const service = createPushService({ env, fetchImpl });
    if (service.config.error) return res.status(503).json({ error: "not_configured", detail: service.config.detail || service.config.error });
    const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    if (!token) return res.status(401).json({ error: "not_signed_in" });
    try {
      const who = await fetchImpl(`${service.config.url}/auth/v1/user`, {
        headers: { apikey: env.VITE_SUPABASE_ANON_KEY || service.config.key, Authorization: `Bearer ${token}` },
      });
      const user = who.ok ? await who.json() : null;
      if (!user?.id) return res.status(401).json({ error: "not_signed_in" });

      const end = async (run) => {
        if (!run?.done) return undefined;
        const stats = await service.rest("/rest/v1/rpc/last_light_day_stats", { method: "POST", body: JSON.stringify({ p_day: day, p_question: today.id }) });
        const players = Math.max(1, Number(stats?.players) || 1);
        return {
          players,
          said: Object.fromEntries((run.answers || []).map((a) => [a.key, Math.round((100 * (Number(stats?.counts?.[a.key]) || 1)) / players)])),
          missed: rarestMissed(today, (run.answers || []).map((a) => a.key), 6, day),
        };
      };

      if (action === "today") {
        const rows = await service.rest(`/rest/v1/last_light_runs?user_id=eq.${user.id}&day=eq.${day}&select=day,question,answers,misses,miles,finished_at`);
        const r = Array.isArray(rows) ? rows[0] : null;
        const run = r ? { day: r.day, question: r.question, answers: r.answers, misses: r.misses, miles: r.miles, done: !!r.finished_at } : null;
        return res.status(200).json({ day, question: asked(today), run, end: await end(run) });
      }

      let matched = null;
      if (action === "answer") {
        if (typeof body.text !== "string" || !body.text.trim() || body.text.length > 60) return res.status(400).json({ error: "bad_request" });
        matched = matchAnswer(today, body.text);
      }
      const result = await service.rest("/rest/v1/rpc/last_light_play", {
        method: "POST",
        body: JSON.stringify({
          p_user: user.id,
          p_day: day,
          p_question: today.id,
          p_key: matched?.key ?? null,
          p_name: matched?.name ?? null,
          p_tier: matched?.tier ?? null,
          p_miles: matched?.miles ?? null,
          p_park: action === "park",
        }),
      });
      if (!["ok", "repeat", "done"].includes(result?.status)) {
        const code = result?.status === "unconfirmed" ? 403 : 400;
        return res.status(code).json({ error: result?.status || "failed" });
      }
      return res.status(200).json({ status: result.status, matched: matched ? shown(matched) : null, run: result.run, end: await end(result.run) });
    } catch (e) {
      console.error("last-light", e);
      return res.status(502).json({ error: "failed", detail: String(e?.message || e).slice(0, 200) });
    }
  };
}

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch (e) {
    return {}; // quiet: a broken body is answered as bad_request
  }
}

export default createHandler();
