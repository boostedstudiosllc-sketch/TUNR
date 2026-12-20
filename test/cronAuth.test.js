// Who can start the scheduled jobs (api/_lib/cron.js): with CRON_SECRET set,
// only a caller with that secret (compared in constant time); without it,
// anyone, but only a few runs an hour, so the open address can't be hammered.
import { test } from "node:test";
import assert from "node:assert/strict";
import { sameSecret, cronGate } from "../api/_lib/cron.js";
import { createHandler as dailyHandler } from "../api/_routes/daily.js";
import { createHandler as remindersHandler } from "../api/_routes/reminders.js";

const ENV = { VITE_SUPABASE_URL: "https://p.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service" };
const fakeRes = () => {
  const r = { statusCode: 0, body: null, headers: {} };
  r.status = (c) => ((r.statusCode = c), r);
  r.json = (b) => ((r.body = b), r);
  r.setHeader = (k, v) => (r.headers[k] = v);
  return r;
};

test("secrets are compared whole, in constant time, and never match when missing", () => {
  assert.equal(sameSecret("s3cret-value", "s3cret-value"), true);
  assert.equal(sameSecret("s3cret-value", "s3cret-valuf"), false);
  assert.equal(sameSecret("s3cret", "s3cret-value"), false, "a prefix isn't enough");
  assert.equal(sameSecret("", ""), false, "an empty secret never matches");
  assert.equal(sameSecret(undefined, "x"), false);
  assert.equal(sameSecret("x", null), false);
});

test("with CRON_SECRET set, only that bearer gets in", async () => {
  const take = async () => assert.fail("no throttle needed when the secret is set");
  assert.deepEqual(await cronGate({ headers: { authorization: "Bearer abc" } }, { CRON_SECRET: "abc" }, take), { ok: true });
  assert.deepEqual(await cronGate({ headers: { authorization: "Bearer abd" } }, { CRON_SECRET: "abc" }, take), { ok: false, status: 401, error: "bad_cron_secret" });
  assert.deepEqual(await cronGate({ headers: {} }, { CRON_SECRET: "abc" }, take), { ok: false, status: 401, error: "bad_cron_secret" });
});

test("without CRON_SECRET, the open job runs a few times an hour at most", async () => {
  const keys = [];
  const gate = (allowed) => cronGate({ headers: {} }, {}, async (key, max, minutes) => (keys.push([key, max, minutes]), allowed), "daily");
  assert.deepEqual(await gate(true), { ok: true });
  assert.deepEqual(await gate(false), { ok: false, status: 429, error: "cron_too_soon" });
  assert.deepEqual(keys[0], ["cron-open:daily", 4, 60]);
});

// The database answers "no more runs this hour" (recovery_take → false).
const throttledDb = (seen) => async (url, init = {}) => {
  const path = new URL(url).pathname;
  seen.push(path);
  if (path.endsWith("/rpc/recovery_take")) {
    assert.match(String(init.body), /cron-open:/);
    return new Response("false", { status: 200 });
  }
  return new Response(path.includes("/rpc/") ? "0" : "[]", { status: 200 });
};

test("the daily job, with no CRON_SECRET, stops once the hour's runs are used", async () => {
  const seen = [];
  const res = fakeRes();
  await dailyHandler({ env: ENV, fetchImpl: throttledDb(seen), webpushImpl: { sendNotification: async () => ({}) } })({ method: "GET", headers: {} }, res);
  assert.equal(res.statusCode, 429);
  assert.equal(res.body.error, "cron_too_soon");
  assert.ok(!seen.some((p) => p.endsWith("/rpc/finish_seasons") || p.endsWith("/rpc/tickets_to_refund")), "none of the jobs ran");
});

test("the reminders job, with no CRON_SECRET, stops once the hour's runs are used", async () => {
  const seen = [];
  const res = fakeRes();
  await remindersHandler({ env: ENV, fetchImpl: throttledDb(seen), webpushImpl: { sendNotification: async () => ({}) } })({ method: "GET", headers: {} }, res);
  assert.equal(res.statusCode, 429);
  assert.equal(res.body.error, "cron_too_soon");
  assert.ok(!seen.some((p) => p.endsWith("/rsvps")), "no reminders were queued");
});

test("a wrong secret is still refused before anything runs", async () => {
  const seen = [];
  const res = fakeRes();
  await dailyHandler({ env: { ...ENV, CRON_SECRET: "right" }, fetchImpl: throttledDb(seen) })({ method: "GET", headers: { authorization: "Bearer wrong" } }, res);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.error, "bad_cron_secret");
  assert.equal(seen.length, 0);
});

test("the Instagram import takes the schedule's secret, and only the whole secret", async () => {
  const { createHandler } = await import("../api/_routes/instagram-sync.js");
  const run = async (authorization) => {
    const seen = [];
    const fetchImpl = async (url) => {
      const path = new URL(url).pathname;
      seen.push(path);
      if (path === "/auth/v1/user") return new Response("{}", { status: 401 });
      return new Response("[]", { status: 200 });
    };
    const res = fakeRes();
    await createHandler({ env: { ...ENV, CRON_SECRET: "sched-secret" }, fetchImpl })({ method: "POST", headers: { authorization } }, res);
    return { res, seen };
  };
  const wrong = await run("Bearer sched-secreT");
  assert.deepEqual([wrong.res.statusCode, wrong.res.body.error], [401, "not_allowed"]);
  const right = await run("Bearer sched-secret");
  assert.notEqual(right.res.statusCode, 401);
  assert.ok(!right.seen.includes("/auth/v1/user"), "the schedule isn't mistaken for a member");
});
