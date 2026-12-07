// Last Light (158): the phone's side. Everything goes through
// /api/last-light, which keeps the answers. Rules and words: lastLightRules.js.
import { supabase } from "./supabase.js";
import { errorReason } from "./errors.js";
import { lightError } from "./lastLightRules.js";

async function call(action, extra = {}, what = "Couldn't reach Last Light.") {
  const headers = { "Content-Type": "application/json" };
  if (["today", "answer", "park"].includes(action)) {
    const { data } = supabase ? await supabase.auth.getSession() : { data: null };
    const token = data?.session?.access_token;
    if (!token) throw new Error(lightError("not_signed_in", what));
    headers.Authorization = `Bearer ${token}`;
  }
  let r, res;
  try {
    r = await fetch("/api/last-light", { method: "POST", headers, body: JSON.stringify({ action, ...extra }) });
    res = await r.json().catch(() => ({}));
  } catch (e) {
    throw new Error(`${what} (${errorReason(e)})`);
  }
  if (!r.ok) {
    const message = lightError(res?.error || `status_${r.status}`, what);
    // The technical side goes to the admins' app error log.
    if (r.status >= 500) errorReason(`last light: ${res?.error || "no answer"}, status ${r.status}${res?.detail ? ` (${res.detail})` : ""}`, message);
    throw new Error(message);
  }
  return res;
}

export const loadToday = () => call("today", {}, "Couldn't load today's drive.");
export const sendAnswer = (text) => call("answer", { text }, "Couldn't send that answer.");
export const parkDrive = () => call("park", {}, "Couldn't park your drive.");
export const practiceQuestion = (skip = []) => call("practice", { skip }, "Couldn't load a practice question.");
export const checkPractice = (id, text) => call("check", { id, text }, "Couldn't check that answer.");
export const revealPractice = (id, keys) => call("reveal", { id, keys }, "Couldn't load the answers.");
