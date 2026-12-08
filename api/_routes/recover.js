// POST /api/recover   Body: { email }
//
// "Lost access to your email?" on the sign-in screen. If `email` is a
// verified backup email (163_backup_email.sql), a one-time sign-in link for
// that account is emailed to it, and the account gets an alert. The answer
// is the same whether or not it matched, so nobody can use this to find out
// which emails are on TUNR (164_backup_email_fixes.sql):
//   - the same words: once an address matched, a failure (no link, the email
//     didn't send, TUNR's email budget just ran out) still answers "ok" and
//     goes to the admins' app error log instead;
//   - the same time: every answer after the lookup waits until `minMs`
//     (3 seconds) from the start, long enough for a link and an email.
// Limits: 3 an hour per address, 10 per network, and TUNR's daily email
// budget (checked before the lookup, so "busy" is the same for everyone).
//
// Errors: method_not_allowed, bad_email, too_many_tries, busy,
// email_not_configured, recover_failed (`detail` says why; only before the
// lookup), push_not_configured.

import { createPushService } from "../_lib/push.js";
import { createMailer, recoveryEmail } from "../_lib/mailer.js";

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const MIN_MS = 3000;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createHandler({ env = process.env, fetchImpl = fetch, mailer = null, minMs = MIN_MS, sleep = pause } = {}) {
  return async function handler(req, res) {
    const started = Date.now();
    const settle = async () => {
      const left = minMs - (Date.now() - started);
      if (left > 0) await sleep(left);
    };
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return res.status(405).json({ error: "method_not_allowed" });
    }
    const service = createPushService({ env, fetchImpl });
    if (service.config.error) {
      return res.status(503).json({ error: service.config.error, detail: service.config.detail });
    }
    const send = mailer || createMailer(env);
    if (send.error) return res.status(503).json({ error: send.error, detail: send.detail });

    const body = typeof req.body === "string" ? safeJson(req.body) : req.body || {};
    const email = String(body.email || "").trim().toLowerCase();
    if (!EMAIL.test(email) || email.length > 254) return res.status(400).json({ error: "bad_email" });

    const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "unknown";
    const rpc = (fn, args) => service.rest(`/rest/v1/rpc/${fn}`, { method: "POST", body: JSON.stringify(args) });
    const sent = { status: "ok" };

    async function sendLink(owner) {
      if (!(await rpc("mail_budget_take", {}))) throw new Error("TUNR's daily email budget ran out");
      const made = await service.rest("/auth/v1/admin/generate_link", {
        method: "POST",
        body: JSON.stringify({ type: "magiclink", email: owner.login_email }),
      });
      const link = made?.action_link || made?.properties?.action_link;
      if (!link) throw new Error("no sign-in link came back");
      const prof = await service.rest(`/rest/v1/profiles?select=username&id=eq.${owner.user_id}`).catch(() => null); // quiet: the email just says "your account"
      await send.send({ to: owner.backup_email, ...recoveryEmail(link, Array.isArray(prof) ? prof[0]?.username : null) });
      await rpc("notify", {
        p_user: owner.user_id,
        p_kind: "security",
        p_title: "Sign-in link sent to your backup email",
        p_body: "Someone asked for it from the sign-in screen. Not you? Nothing happens unless that inbox opens it.",
        p_link: null,
        p_dedupe: null,
      }).catch((e) => console.error("recover notify", e)); // quiet: the link went out; the alert is extra
    }

    try {
      if (!(await rpc("recovery_take", { p_key: `recover-ip:${ip}`, p_max: 10, p_minutes: 60 }))) return res.status(429).json({ error: "too_many_tries" });
      if (!(await rpc("recovery_take", { p_key: `recover:${email}`, p_max: 3, p_minutes: 60 }))) return res.status(429).json({ error: "too_many_tries" });

      if (!((await rpc("mail_budget_left", {})) > 0)) return res.status(429).json({ error: "busy" });

      const rows = await rpc("backup_email_owner", { p_email: email });
      const owner = Array.isArray(rows) ? rows[0] : null;
      if (owner?.user_id && owner.login_email) {
        try {
          await sendLink(owner);
        } catch (e) {
          // quiet: telling this caller would tell them the email is someone's backup; the admins see it instead
          console.error("recover send", e);
          await rpc("report_app_error", {
            p_shown: "A sign-in link to a backup email didn't go out.",
            p_detail: String(e?.message || e).slice(0, 300),
            p_page: "/api/recover",
            p_agent: null,
          }).catch((e2) => console.error("recover log", e2)); // quiet: already in the server log above
        }
      }
      await settle();
      return res.status(200).json(sent);
    } catch (e) {
      console.error("recover", e);
      return res.status(502).json({ error: "recover_failed", detail: String(e?.message || e).slice(0, 200) });
    }
  };
}

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch (e) {
    return {};
  }
}

export default createHandler();
