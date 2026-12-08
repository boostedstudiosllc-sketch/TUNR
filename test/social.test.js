import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NOTE_MAX, CAPTION_MAX, DM_MAX, REQUEST_LIMIT, AUDIENCES, DM_FOLLOWERS, DM_OTHERS, socialError, messageHint, ago, storyPath, stepStory, seenLine, chatTime } from "../src/lib/socialRules.js";
import { cleanExpiredStories } from "../api/_lib/stories.js";

const sql = readFileSync(new URL("../supabase/migrations/161_notes_stories_messages.sql", import.meta.url), "utf8");

test("limits and choices match the database", () => {
  assert.match(sql, new RegExp(`body text not null check \\(char_length\\(btrim\\(body\\)\\) between 1 and ${NOTE_MAX}\\)`), "note length");
  assert.match(sql, new RegExp(`caption is null or char_length\\(caption\\) <= ${CAPTION_MAX}`), "caption length");
  assert.match(sql, new RegExp(`between 1 and ${DM_MAX}\\)`), "message length");
  assert.match(sql, new RegExp(`>= ${REQUEST_LIMIT} then\\s+return jsonb_build_object\\('status', 'wait_for_accept'\\)`), "request limit");
  assert.match(sql, new RegExp(`audience in \\(${AUDIENCES.map((a) => `'${a.id}'`).join(", ")}\\)`));
  assert.match(sql, new RegExp(`dm_followers in \\(${["chats", "requests"].map((a) => `'${a}'`).join(", ")}\\)`));
  for (const o of [...DM_FOLLOWERS, ...DM_OTHERS]) assert.ok(sql.includes(`'${o.id}'`), o.id);
});

test("every status the database sends has plain words, and unknown ones still show", () => {
  const statuses = new Set([...sql.matchAll(/'status', '([a-z_]+)'/g)].map((m) => m[1]));
  statuses.delete("ok");
  for (const s of statuses) assert.doesNotMatch(socialError(s, "Couldn't."), new RegExp(`\\(${s}\\)`), `${s} has words`);
  assert.equal(socialError("not_accepting", "Couldn't send that."), "Couldn't send that. (They aren't taking messages from you.)");
  assert.equal(socialError("weird_thing"), "Couldn't do that. (weird_thing)");
});

test("story photos are named the way the database accepts: your folder, a safe name, .jpg", () => {
  const uid = "6f0c0a5e-6b9a-4a43-9d2f-0f6cdd1f6d11";
  const re = new RegExp(`^${uid}/[A-Za-z0-9_-]{8,64}\\.(jpg|webp)$`);
  assert.ok(sql.includes("'/[A-Za-z0-9_-]{8,64}\\.(jpg|webp)$'"), "the database's rule is the one tested here");
  for (let i = 0; i < 50; i++) assert.match(storyPath(uid), re);
  assert.match(storyPath(uid, () => ""), re, "even with an empty random part");
  assert.notEqual(storyPath(uid), storyPath(uid));
});

test("taps: the left third goes back, the rest goes on, past the ends moves to the next person", () => {
  assert.deepEqual(stepStory(0, 3, 300, 390), { index: 1 });
  assert.deepEqual(stepStory(1, 3, 50, 390), { index: 0 });
  assert.deepEqual(stepStory(2, 3, 300, 390), { done: "next" });
  assert.deepEqual(stepStory(0, 3, 10, 390), { done: "prev" });
});

test("where a first message lands, Seen, and how long ago", () => {
  assert.equal(messageHint("chat"), "");
  assert.match(messageHint("request", "g30.rollie"), /@g30\.rollie's message requests/);
  assert.match(messageHint("not_accepting", "g30.rollie"), /isn't taking messages/);
  const m = (id, from, at) => ({ id, sender_id: from, created_at: at });
  const msgs = [m(1, "them", "2026-12-08T10:00:00Z"), m(2, "me", "2026-12-08T10:05:00Z")];
  assert.equal(seenLine(msgs, "me", "2026-12-08T10:06:00Z"), "Seen");
  assert.equal(seenLine(msgs, "me", "2026-12-08T10:04:00Z"), "", "read before your message");
  assert.equal(seenLine([...msgs, m(3, "them", "2026-12-08T10:07:00Z")], "me", "2026-12-08T10:08:00Z"), "", "only under your last message");
  const now = Date.parse("2026-12-08T12:00:00Z");
  assert.deepEqual(["2026-12-08T11:59:30Z", "2026-12-08T11:55:00Z", "2026-12-08T09:00:00Z", "2026-12-06T12:00:00Z", "2026-11-20T12:00:00Z"].map((t) => ago(t, now)), ["now", "5m", "3h", "2d", "2w"]);
  assert.equal(ago("not a date", now), "");
});

test("the daily job deletes expired story photos, then the stories", async () => {
  const calls = [];
  const service = {
    rest: async (path, init = {}) => {
      calls.push({ path, method: init.method, body: init.body ? JSON.parse(init.body) : null });
      if (path === "/rest/v1/rpc/expired_stories") return [{ id: "a1", photo_path: "u/one.jpg" }, { id: "b2", photo_path: "u/two.jpg" }];
      return null;
    },
  };
  assert.equal(await cleanExpiredStories(service), 2);
  assert.deepEqual(calls[1], { path: "/storage/v1/object/stories", method: "DELETE", body: { prefixes: ["u/one.jpg", "u/two.jpg"] } });
  assert.equal(calls[2].path, "/rest/v1/stories?id=in.(a1,b2)");
  assert.equal(calls[2].method, "DELETE");

  // Photos first: if storage fails, the stories stay for tomorrow's run.
  const kept = [];
  const failing = { rest: async (path, init = {}) => (path.includes("expired") ? [{ id: "a1", photo_path: "u/one.jpg" }] : path.startsWith("/storage") ? Promise.reject(new Error("storage down")) : kept.push(path)) };
  await assert.rejects(cleanExpiredStories(failing), /storage down/);
  assert.equal(kept.length, 0);
  assert.equal(await cleanExpiredStories({ rest: async () => [] }), 0, "nothing to do is fine");
});

test("only the person a message was sent to can report it, and messages never go to admins otherwise", () => {
  assert.match(sql, /with check \(user_id = auth\.uid\(\) and target_type <> 'message'\)/);
  assert.match(sql, /m\.sender_id <> auth\.uid\(\) and auth\.uid\(\) in \(t\.a, t\.b\)/);
  assert.doesNotMatch(sql, /is_admin\(\)[^;]*dm_messages/, "no admin read path to messages");
});

test("chat times: weekday for this week, the date for anything older", () => {
  const now = Date.parse("2026-12-08T18:00:00");
  assert.match(chatTime("2026-12-06T12:21:00", now), /^Sun,? 12:21\sPM$/);
  assert.match(chatTime("2026-11-15T12:21:00", now), /^Nov 15,? 12:21\sPM$/);
  assert.match(chatTime("2025-11-15T12:21:00", now), /2025/);
  assert.doesNotMatch(chatTime("2026-11-15T12:21:00", now), /2026/, "no year for this year");
  assert.equal(chatTime("not a date", now), "");
});
