import { test } from "node:test";
import assert from "node:assert/strict";
import { createHandler } from "../api/_routes/daily.js";

test("the daily job runs recaps, the weekly digest and ticket refunds, and keeps going when one fails", async () => {
  const paths = [];
  const fetchImpl = async (url) => {
    const path = new URL(url).pathname;
    paths.push(path);
    if (path.endsWith("/rpc/send_weekly_digests")) return new Response(JSON.stringify({ message: "boom" }), { status: 500 });
    if (path.endsWith("/rpc/tickets_to_refund")) return new Response("[]", { status: 200 });
    if (path.endsWith("/rpc/recovery_take")) return new Response("true", { status: 200 }); // the open-run limiter (no CRON_SECRET here)
    return new Response(path.includes("/rpc/") ? "0" : "[]", { status: 200 });
  };
  const env = { VITE_SUPABASE_URL: "https://p.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service", VAPID_PUBLIC_KEY: "x", VAPID_PRIVATE_KEY: "y" };
  const out = { code: 0, body: null };
  const res = { status: (c) => ((out.code = c), res), json: (b) => ((out.body = b), res), setHeader() {} };
  await createHandler({ env, fetchImpl, webpushImpl: { setVapidDetails() {}, sendNotification: async () => ({}) }, now: () => new Date("2026-12-03T13:00:00Z") })({ method: "GET", headers: {} }, res);
  for (const fn of ["queue_meet_recaps", "send_weekly_digests", "tickets_to_refund"]) assert.ok(paths.some((p) => p.endsWith(`/rpc/${fn}`)), `calls ${fn}`);
  assert.match(out.body.digestsError || "", /boom/, "a failing step is reported");
  assert.deepEqual(out.body.ticketRefunds, { refunded: 0, failed: 0 }, "and the rest still run");
});
