// Email TUNR's server sends itself (backup-email codes and recovery links).
// Everything else (confirmations, password resets) goes through Supabase.
//
// Uses the same Gmail sender as Supabase's custom SMTP: set SMTP_USER (the
// Gmail address) and SMTP_PASS (its app password) in Vercel. SMTP_HOST and
// SMTP_PORT default to Gmail (smtp.gmail.com, 465).

import nodemailer from "nodemailer";

export function mailConfig(env = process.env) {
  if (!env.SMTP_USER || !env.SMTP_PASS) return { error: "email_not_configured", detail: "SMTP_USER and SMTP_PASS aren't set in Vercel" };
  const port = Number(env.SMTP_PORT || 465);
  return {
    host: env.SMTP_HOST || "smtp.gmail.com",
    port,
    secure: port === 465,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    from: `"TUNR" <${env.SMTP_USER}>`,
  };
}

// sendMail({ to, subject, text, html }) → resolves when the sender took it.
export function createMailer(env = process.env, transportImpl = (c) => nodemailer.createTransport(c)) {
  const config = mailConfig(env);
  if (config.error) return { error: config.error, detail: config.detail };
  const transport = transportImpl({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: config.auth,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  return {
    send: ({ to, subject, text, html }) => transport.sendMail({ from: config.from, to, subject, text, html }),
  };
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const wrap = (inner) =>
  `<div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#111">` +
  `<div style="font-size:28px;font-weight:900;letter-spacing:-1px">TUN<span style="color:#0080F0">R</span></div>${inner}` +
  `<p style="color:#777;font-size:12px;margin-top:28px">Didn't ask for this? You can ignore it. Nothing changes unless someone uses it.</p></div>`;

export function codeEmail(code) {
  return {
    subject: `${code} is your TUNR backup email code`,
    text: `Your code to add this address as your TUNR backup email: ${code}\n\nIt works for 15 minutes. If you lose your sign-in email, TUNR can send a sign-in link here.\n\nDidn't ask for this? Ignore it.`,
    html: wrap(
      `<p>Your code to add this address as your TUNR backup email:</p>` +
        `<p style="font-size:32px;font-weight:900;letter-spacing:6px">${esc(code)}</p>` +
        `<p>It works for 15 minutes. If you lose your sign-in email, TUNR can send a sign-in link here.</p>`,
    ),
  };
}

export function recoveryEmail(link, username) {
  const who = username ? `@${username}` : "your account";
  return {
    subject: "Your TUNR sign-in link",
    text: `Someone asked to sign in to ${who} with this backup email. If it was you, open this link (it works once and runs out within an hour):\n\n${link}\n\nThen go to Settings → Backup email to make this your sign-in email, or Settings → Password to set a new password.\n\nDidn't ask for this? Ignore it.`,
    html: wrap(
      `<p>Someone asked to sign in to <b>${esc(who)}</b> with this backup email. If it was you:</p>` +
        `<p><a href="${esc(link)}" style="display:inline-block;background:#0080F0;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:700">SIGN IN TO TUNR</a></p>` +
        `<p>It works once and runs out within an hour. Then go to Settings → Backup email to make this your sign-in email, or set a new password.</p>`,
    ),
  };
}

// Heads-ups to the sign-in email (164_backup_email_fixes.sql).
export function backupAddedEmail(backup) {
  return {
    subject: "A backup email was added to your TUNR account",
    text: `${backup} was just added as the backup email on your TUNR account. It can be sent a link that signs in to your account.\n\nNot you? Sign in, go to Settings → Backup email and remove it, then change your password.`,
    html: wrap(
      `<p><b>${esc(backup)}</b> was just added as the backup email on your TUNR account. It can be sent a link that signs in to your account.</p>` +
        `<p>Not you? Sign in, go to Settings → Backup email and remove it, then change your password.</p>`,
    ),
  };
}

export function loginChangedEmail(newEmail) {
  return {
    subject: "Your TUNR sign-in email changed",
    text: `Your TUNR account now signs in with ${newEmail} (its backup email) instead of this address.\n\nNot you? Reply to this email so TUNR can help you get the account back.`,
    html: wrap(
      `<p>Your TUNR account now signs in with <b>${esc(newEmail)}</b> (its backup email) instead of this address.</p>` +
        `<p>Not you? Reply to this email so TUNR can help you get the account back.</p>`,
    ),
  };
}
