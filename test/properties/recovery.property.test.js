// "Lost access to your email?" (api/_routes/recover.js, 164): the answer must
// not tell anyone whether an address is someone's backup.
// Bugs covered (docs/BUG_INVENTORY.md): recovery answering differently (or
// faster) when the email matched, and failures after a match leaking out
// instead of going to the admins' log (2d930ae).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fc, checkAsync } from "./_fc.js";
import { createHandler } from "../../api/_routes/recover.js";

const ENV = { VITE_SUPABASE_URL: "https://p.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service" };
const json = (b, status = 200) => new Response(JSON.stringify(b), { status });

// Where a matched recovery can go wrong after the lookup.
const FAILS = ["none", "budget_spent", "no_link", "link_error", "mail_throws", "notify_fails", "profile_fails"];

async function ask(email, { matched, fail }) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const path = String(url).replace(ENV.VITE_SUPABASE_URL, "");
    calls.push(path);
    if (path === "/rest/v1/rpc/recovery_take") return json(true);
    if (path === "/rest/v1/rpc/mail_budget_left") return json(50);
    if (path === "/rest/v1/rpc/backup_email_owner") return json(matched ? [{ user_id: "u1", login_email: "login@x.com", backup_email: email }] : []);
    if (path === "/rest/v1/rpc/mail_budget_take") return json(fail !== "budget_spent");
    if (path === "/auth/v1/admin/generate_link") return fail === "link_error" ? json({ msg: "Email rate limit exceeded" }, 429) : json(fail === "no_link" ? { id: "u1" } : { action_link: "https://p.supabase.co/auth/v1/verify?t=1" });
    if (path.startsWith("/rest/v1/profiles")) return fail === "profile_fails" ? json({ message: "boom" }, 500) : json([{ username: "sam" }]);
    if (path === "/rest/v1/rpc/notify") return fail === "notify_fails" ? json({ message: "boom" }, 500) : json(null);
    if (path === "/rest/v1/rpc/report_app_error") return json(null);
    return json({ message: `unexpected ${path}` }, 500);
  };
  const mailer = { send: async () => { if (fail === "mail_throws") throw new Error("Invalid login: 535 SMTP_PASS rejected"); } };
  const waits = [];
  const res = { statusCode: 0, body: null, setHeader() {} };
  res.status = (c) => ((res.statusCode = c), res);
  res.json = (b) => ((res.body = b), res);
  const quiet = console.error;
  console.error = () => {};
  try {
    await createHandler({ env: ENV, fetchImpl, mailer, minMs: 60_000, sleep: async (ms) => waits.push(ms) })({ method: "POST", headers: { "x-forwarded-for": "1.2.3.4" }, body: { email } }, res);
  } finally {
    console.error = quiet;
  }
  return { status: res.statusCode, body: res.body, waited: waits.length === 1 && waits[0] > 50_000, logged: calls.includes("/rest/v1/rpc/report_app_error") };
}

const address = fc.tuple(fc.stringMatching(/^[a-z0-9._+-]{1,12}$/), fc.constantFrom("gmail.com", "x.co", "mail.example.org")).map(([a, d]) => `${a}@${d}`);

test("recovery: matched or not, and whatever fails after a match, the caller gets the same answer after the same wait", async () => {
  await checkAsync(
    fc.asyncProperty(address, fc.constantFrom(...FAILS), async (email, fail) => {
      const none = await ask(email, { matched: false, fail: "none" });
      const hit = await ask(email, { matched: true, fail });
      assert.deepEqual([hit.status, hit.body], [none.status, none.body], `${email} with ${fail}`);
      assert.deepEqual([none.status, none.body], [200, { status: "ok" }]);
      assert.ok(none.waited && hit.waited, "both wait out the same minimum time");
      // A failure after a match goes to the admins, never to the caller.
      if (["budget_spent", "no_link", "link_error", "mail_throws"].includes(fail)) assert.ok(hit.logged, `${fail} reaches the app error log`);
      assert.equal(none.logged, false);
      return true;
    }),
    150
  );
});
