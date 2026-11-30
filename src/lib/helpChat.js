// The Help assistant, from the app (api/_routes/help.js). Messages stay on
// this screen; the server doesn't keep them.
import { supabase } from "./supabase.js";
import { errorReason, withReason } from "./errors.js";
import { helpError } from "./helpRules.js";

export async function askHelp(messages) {
  let token = null;
  if (supabase) {
    const { data } = await supabase.auth.getSession();
    token = data?.session?.access_token || null;
  }
  let res;
  try {
    res = await fetch("/api/help", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ messages: messages.slice(-8).map((m) => ({ role: m.role, text: m.text })) }),
    });
  } catch (e) {
    throw new Error(`Couldn't reach TUNR Help. (${errorReason(e)})`);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.answer) throw new Error(helpError(body.error || `http_${res.status}`, body));
  return { answer: body.answer, left: body.left };
}

// 👍/👎 on an answer: only its topic (helpRules.topicOf) is sent, never words.
export async function rateAnswer(topic, up) {
  if (!supabase) throw new Error("Rating needs a connection to TUNR.");
  const { data, error } = await supabase.rpc("rate_help_answer", { p_topic: topic, p_up: up });
  if (error) throw new Error(withReason("Couldn't send your rating.", error));
  if (data?.status === "rate_limit") throw new Error("That's a lot of ratings today. Thanks for them!");
  if (data?.status !== "ok") throw new Error(`Couldn't send your rating. (${String(data?.status || "no answer").replace(/_/g, " ")})`);
}

export async function loadHelpRatings(days = 30) {
  if (!supabase) return { topics: [], questions: 0 };
  const { data, error } = await supabase.rpc("admin_help_ratings", { p_days: days });
  if (error) throw new Error(withReason("Couldn't load the Help ratings.", error));
  return data || { topics: [], questions: 0 };
}
