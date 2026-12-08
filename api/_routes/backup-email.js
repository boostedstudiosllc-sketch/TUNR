// POST /api/backup-email   (Authorization: Bearer <session>)
//
// A second email for getting back in (163_backup_email.sql).
//   { action: "start", email }  emails a 6-digit code to it (15 minutes)
//   { action: "verify", code }  the code from that email: now it's live
//   { action: "remove" }        takes it off
//   { action: "make_login" }    the backup becomes the sign-in email
//
// Errors: method_not_allowed, not_signed_in, bad_action, not_confirmed,
// bad_email, same_as_login, in_use, wait, no_code, expired, too_many_tries,
// bad_code (`left`), no_backup, email_not_configured, email_send_failed,
// backup_failed (`detail` says why), push_not_configured.

import crypto from "node:crypto";
import { createPushService } from "../_lib/push.js";
import { createMailer, codeEmail } from "../_lib/mailer.js";

export const codeHash = (userId, code) => crypto.createHash("sha256").update(`${userId}:${String(code).trim()}`).digest("hex");
export const newCode = () => String(crypto.randomInt(0, 1000000)).padStart(6, "0");

const STATUS_HTTP = { ok: 200, wait: 429, bad_code: 400, too_many_tries: 429 };

export function createHandler({ env = process.env, fetchImpl = fetch, mailer = null, makeCode = newCode } = {}) {
  return async function handler(req, res) {
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return res.status(405).json({ error: "method_not_allowed" });
    }
    const service = createPushService({ env, fetchImpl });
    if (service.config.error) {
      return res.status(503).json({ error: service.config.error, detail: service.config.detail });
    }
    const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    if (!token) return res.status(401).json({ error: "not_signed_in" });
    const who = await fetchImpl(`${service.config.url}/auth/v1/user`, {
      headers: { apikey: env.VITE_SUPABASE_ANON_KEY || service.config.key, Authorization: `Bearer ${token}` },
    });
    const user = who.ok ? await who.json() : null;
    if (!user?.id) return res.status(401).json({ error: "not_signed_in" });

    const body = typeof req.body === "string" ? safeJson(req.body) : req.body || {};
    const rpc = (fn, args) => service.rest(`/rest/v1/rpc/${fn}`, { method: "POST", body: JSON.stringify(args) });
    const answer = (r) => {
      const status = r?.status || "backup_failed";
      if (status === "ok") return res.status(200).json(r);
      return res.status(STATUS_HTTP[status] || 400).json({ ...r, error: status });
    };

    try {
      if (body.action === "start") {
        const send = mailer || createMailer(env);
        if (send.error) return res.status(503).json({ error: send.error, detail: send.detail });
        const code = makeCode();
        const r = await rpc("backup_email_start", { p_user: user.id, p_email: String(body.email || ""), p_code_hash: codeHash(user.id, code) });
        if (r?.status !== "ok") return answer(r);
        try {
          await send.send({ to: r.email, ...codeEmail(code) });
        } catch (e) {
          console.error("backup-email send", e);
          return res.status(502).json({ error: "email_send_failed", detail: String(e?.message || e).slice(0, 200) });
        }
        return res.status(200).json({ status: "ok", pending_email: r.email });
      }
      if (body.action === "verify") {
        const code = String(body.code || "").replace(/\D/g, "");
        if (code.length !== 6) return res.status(400).json({ error: "bad_code", left: null });
        return answer(await rpc("backup_email_verify", { p_user: user.id, p_code_hash: codeHash(user.id, code) }));
      }
      if (body.action === "remove") {
        await rpc("backup_email_remove", { p_user: user.id });
        return res.status(200).json({ status: "ok" });
      }
      if (body.action === "make_login") {
        const rows = await service.rest(`/rest/v1/backup_emails?select=email&user_id=eq.${user.id}&email=not.is.null`);
        const backup = Array.isArray(rows) && rows[0]?.email;
        if (!backup) return res.status(400).json({ error: "no_backup" });
        const used = await rpc("backup_email_used", { p_email: backup, p_user: user.id });
        if (used === "in_use") return res.status(409).json({ error: "in_use" });
        await service.rest(`/auth/v1/admin/users/${user.id}`, { method: "PUT", body: JSON.stringify({ email: backup, email_confirm: true }) });
        await rpc("backup_email_remove", { p_user: user.id });
        await rpc("notify", {
          p_user: user.id,
          p_kind: "security",
          p_title: "Sign-in email changed",
          p_body: `You now sign in with ${backup}. Add a new backup email in Settings.`,
          p_link: null,
          p_dedupe: null,
        }).catch((e) => console.error("backup-email notify", e)); // quiet: the change worked; the alert is extra
        return res.status(200).json({ status: "ok", email: backup });
      }
      return res.status(400).json({ error: "bad_action" });
    } catch (e) {
      console.error("backup-email", e);
      return res.status(502).json({ error: "backup_failed", detail: String(e?.message || e).slice(0, 200) });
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
