// Notes, stories and direct messages (161_notes_stories_messages.sql): the
// phone's side. Words and limits: socialRules.js.
import { supabase } from "./supabase.js";
import { withReason, friendlyWriteError } from "./errors.js";
import { socialError, storyPath } from "./socialRules.js";
import { reportContent } from "./community.js";

const need = (what) => {
  if (!supabase) throw new Error(`${what} (no connection to TUNR's server)`);
};

async function rpc(name, args, what) {
  need(what);
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(withReason(what, error));
  return data;
}
// RPCs that answer { status }: anything but ok becomes a plain-words error.
async function act(name, args, what, ok = ["ok"]) {
  const data = await rpc(name, args, what);
  if (!ok.includes(data?.status)) throw new Error(socialError(data?.status, what));
  return data;
}

// ---------- settings ----------
export const DEFAULT_SOCIAL = { audience: "everyone", dm_followers: "requests", dm_others: "requests" };
export async function loadSocialSettings(userId) {
  need("Couldn't load your privacy settings.");
  const { data, error } = await supabase.from("social_settings").select("audience, dm_followers, dm_others").eq("user_id", userId).maybeSingle();
  if (error) throw new Error(withReason("Couldn't load your privacy settings.", error));
  return { ...DEFAULT_SOCIAL, ...(data || {}) };
}
export async function saveSocialSettings(userId, patch) {
  need("Couldn't save that setting.");
  const { error } = await supabase.from("social_settings").upsert({ user_id: userId, ...patch, updated_at: new Date().toISOString() });
  if (error) throw new Error(friendlyWriteError(error, "Couldn't save that setting."));
}

// ---------- notes ----------
export const setNote = (body) => act("set_profile_note", { p_body: body }, "Couldn't post your note.").then((d) => d.note);
export async function clearNote(userId) {
  need("Couldn't take your note down.");
  const { error } = await supabase.from("profile_notes").delete().eq("user_id", userId);
  if (error) throw new Error(friendlyWriteError(error, "Couldn't take your note down."));
}
export const reportNote = (userId, reason) => reportContent("note", userId, reason);

// ---------- the row of circles and profiles ----------
export const loadTray = () => rpc("social_tray", {}, "Couldn't load stories.").then((r) => r || []);
export const loadPersonSocial = (userId) => rpc("person_social", { p_user: userId }, "Couldn't load their note and stories.");

// ---------- stories ----------
export const loadStories = (userId) => rpc("user_stories", { p_user: userId }, "Couldn't load their stories.").then((r) => r || []);
export const markSeen = (storyId) => rpc("mark_story_seen", { p_story: storyId }, "Couldn't mark that story seen.");
export const storyViewers = (storyId) => rpc("story_viewers", { p_story: storyId }, "Couldn't load who saw it.").then((r) => r || []);
export const reportStory = (storyId, reason) => reportContent("story", storyId, reason);

// Photos are private: a signed link for an hour, cached so flipping back
// and forth doesn't ask again.
const signed = new Map();
export async function storyPhotoUrl(path) {
  const hit = signed.get(path);
  if (hit && hit.until > Date.now()) return hit.url;
  need("Couldn't load that story.");
  const { data, error } = await supabase.storage.from("stories").createSignedUrl(path, 3600);
  if (error) throw new Error(withReason("Couldn't load that story.", error));
  signed.set(path, { url: data.signedUrl, until: Date.now() + 50 * 60 * 1000 });
  return data.signedUrl;
}

// Re-draw the photo as a fresh JPEG: smaller, the right way up, and with
// nothing hidden in it (no GPS or camera details). Never uploads the original.
export async function storyJpeg(file) {
  if (!file?.type?.startsWith("image/")) throw new Error("Couldn't use that file. (pick a photo)");
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch (e) {
    throw new Error("Couldn't read that photo. (try a JPEG or a screenshot)");
  }
  const scale = Math.min(1, 1440 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
  if (!blob) throw new Error("Couldn't prepare that photo. (your phone couldn't re-save it)");
  return blob;
}

export async function postStory(userId, file, caption = "", eventId = null) {
  need("Couldn't post your story.");
  const jpeg = await storyJpeg(file);
  const path = storyPath(userId);
  const up = await supabase.storage.from("stories").upload(path, jpeg, { contentType: "image/jpeg", upsert: false });
  if (up.error) throw new Error(withReason("Couldn't upload your story.", up.error));
  try {
    return await act("post_story", { p_path: path, p_caption: caption || null, p_event: eventId }, "Couldn't post your story.");
  } catch (e) {
    await supabase.storage.from("stories").remove([path]).catch(() => {}); // quiet: tidying up after the error already shown
    throw e;
  }
}

export async function deleteStory(story) {
  need("Couldn't delete that story.");
  const { error } = await supabase.from("stories").delete().eq("id", story.id);
  if (error) throw new Error(friendlyWriteError(error, "Couldn't delete that story."));
  await supabase.storage.from("stories").remove([story.photo_path]).catch(() => {}); // quiet: the story is gone; the daily job tidies leftovers
}

// ---------- messages ----------
export const loadInbox = () => rpc("dm_inbox", {}, "Couldn't load your messages.").then((r) => r || []);
export const loadUnread = () => rpc("dm_unread", {}, "Couldn't check your messages.");
export const loadThread = (threadId, before = null) => act("dm_thread", { p_thread: threadId, p_before: before }, "Couldn't open that chat.");
export const threadWith = (userId) => rpc("dm_thread_with", { p_user: userId }, "Couldn't open that chat.");
export const canMessage = (userId) => rpc("dm_can_message", { p_user: userId }, "Couldn't check messaging.");
export const sendDm = (to, body, storyId = null) => act("send_dm", { p_to: to, p_body: body, p_story: storyId }, "Couldn't send that.");
export const markRead = (threadId) => act("dm_update", { p_thread: threadId, p_action: "read" }, "Couldn't mark that chat read.");
export const acceptRequest = (threadId) => act("dm_update", { p_thread: threadId, p_action: "accept" }, "Couldn't accept that request.");
export const declineRequest = (threadId) => act("dm_update", { p_thread: threadId, p_action: "decline" }, "Couldn't delete that request.");
export const clearChat = (threadId) => act("dm_update", { p_thread: threadId, p_action: "clear" }, "Couldn't delete that chat.");
export const unsend = (messageId) => act("dm_unsend", { p_message: messageId }, "Couldn't unsend that.");
export const reportDm = (messageId, reason) => act("report_dm", { p_message: messageId, p_reason: reason }, "Couldn't send the report.");

// New messages in a chat, live (with a slow poll in case the live link drops).
export function watchThread(threadId, onChange, pollMs = 15000) {
  if (!supabase) return () => {};
  const channel = supabase
    .channel(`dm:${threadId}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "dm_messages", filter: `thread_id=eq.${threadId}` }, () => onChange())
    .subscribe();
  const timer = setInterval(() => {
    if (typeof document === "undefined" || document.visibilityState === "visible") onChange();
  }, pollMs);
  return () => {
    clearInterval(timer);
    supabase.removeChannel(channel);
  };
}
