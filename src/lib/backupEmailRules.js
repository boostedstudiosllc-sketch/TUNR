// Backup email (163): plain words for each answer from the server.
import { errorReason } from "./errors.js";

export function backupError(body, what = "Couldn't do that.") {
  const code = body?.error;
  const words = {
    not_confirmed: "Confirm your sign-in email first (check your inbox), then add a backup.",
    bad_email: "That doesn't look like an email address.",
    same_as_login: "That's already your sign-in email. Use a different one, like a work or school address.",
    in_use: "That email is already on another TUNR account.",
    wait: "You've asked too many times for now (5 an hour, 10 a day). Wait a bit, then try again.",
    address_wait: "That address has had enough codes for now (3 an hour, 5 a day). Wait an hour, then try again.",
    busy: `${what} (TUNR has sent too many emails today. Try again tomorrow)`,
    no_code: "That code isn't active any more. Send a new one.",
    expired: "That code ran out (they last 15 minutes). Send a new one.",
    too_many_tries: "Too many tries. Wait a while, or send a new code.",
    bad_code: body?.left ? `That code isn't right. ${body.left} ${body.left === 1 ? "try" : "tries"} left.` : "That code isn't right. It's the 6 numbers in the email.",
    no_backup: "You don't have a confirmed backup email yet.",
    email_not_configured: `${what} (TUNR can't send emails yet. The owner needs to finish setting it up)`,
    email_send_failed: `${what} (the email didn't send: ${errorReason(body?.detail || "unknown")})`,
    not_signed_in: "You were signed out. Sign in again, then try.",
    network: `${what} (no connection)`,
    busy: `${what} (TUNR has sent a lot of emails today. Try again tomorrow)`,
    push_not_configured: `${what} (TUNR's server isn't set up for this yet)`,
    recover_failed: `${what} (TUNR's server is having trouble. Try again in a minute)`,
    backup_failed: `${what} (TUNR's server is having trouble. Try again in a minute)`,
  };
  // The technical reason still goes to the admins' app error log.
  if (body?.detail && words[code] && /_(failed|configured)$/.test(code)) errorReason(body.detail, what);
  if (words[code]) return words[code];
  return `${what} (${errorReason(body?.detail || code || "unknown") || code})`;
}
