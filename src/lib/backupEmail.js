// Backup email (163_backup_email.sql, api/_routes/backup-email.js and
// api/_routes/recover.js): the phone's side, and the words for each answer.
import { supabase } from "./supabase.js";
import { callApi } from "./store.js";
import { withReason } from "./errors.js";
import { backupError } from "./backupEmailRules.js";

async function call(action, extra, what) {
  if (!supabase) throw new Error(`${what} (no connection to TUNR's server)`);
  const { data } = await supabase.auth.getSession();
  const body = await callApi("/api/backup-email", { action, ...extra }, data?.session?.access_token);
  if (body.error) throw new Error(backupError(body, what));
  return body;
}

export async function loadBackupEmail() {
  if (!supabase) throw new Error("Couldn't load your backup email. (no connection to TUNR's server)");
  const { data, error } = await supabase.rpc("my_backup_email");
  if (error) throw new Error(withReason("Couldn't load your backup email.", error));
  return data || { email: null, verified_at: null, pending_email: null };
}
export const startBackupEmail = (email) => call("start", { email: String(email || "").trim() }, "Couldn't send the code.");
export const verifyBackupEmail = (code) => call("verify", { code: String(code || "").replace(/\D/g, "") }, "Couldn't check that code.");
export const cancelBackupChange = () => call("cancel", {}, "Couldn't cancel that change.");
export const removeBackupEmail = () => call("remove", {}, "Couldn't remove your backup email.");
export const makeBackupLogin = () => call("make_login", {}, "Couldn't change your sign-in email.");

// From the sign-in screen. Same answer whether or not the email matched.
export async function recoverWithBackup(email) {
  const body = await callApi("/api/recover", { email: String(email || "").trim() });
  if (body.error === "too_many_tries") throw new Error("Too many tries for now. Wait an hour, then try again.");
  if (body.error) throw new Error(backupError(body, "Couldn't send the sign-in link."));
}
