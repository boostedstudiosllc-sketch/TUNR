// POST /api/recover   Body: { email }
//
// "Lost access to your email?" on the sign-in screen. If `email` is a
// verified backup email (163_backup_email.sql), a one-time sign-in link for
// that account is emailed to it, and the account gets an alert. The answer
// is the same whether or not it matched, so nobody can use this to find out
// which emails are on TUNR. Limits: 3 an hour per address, 10 per network.
//
// Errors: method_not_allowed, bad_email, too_many_tries, email_not_configured,
// recover_failed (`detail` says why), push_not_configured.

import { createPushService } from "../_lib/push.js";
import { createMailer, recoveryEmail } from "../_lib/mailer.js";

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function createHandler({ env = process.env, fetchImpl = fetch, mailer = null } = {}) {
  return async function handler(req, res) {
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

    try {
      if (!(await rpc("recovery_take", { p_key: `recover-ip:${ip}`, p_max: 10, p_minutes: 60 }))) return res.status(429).json({ error: "too_many_tries" });
      if (!(await rpc("recovery_take", { p_key: `recover:${email}`, p_max: 3, p_minutes: 60 }))) return res.status(429).json({ error: "too_many_tries" });

      const rows = await rpc("backup_email_owner", { p_email: email });
      const owner = Array.isArray(rows) ? rows[0] : null;
      if (!owner?.user_id || !owner.login_email) return res.status(200).json(sent);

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
