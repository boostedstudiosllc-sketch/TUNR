import test from "node:test";
import assert from "node:assert/strict";
import { createHandler as backupHandler, codeHash } from "../api/_routes/backup-email.js";
import { createHandler as recoverHandler } from "../api/_routes/recover.js";
import { mailConfig, createMailer, codeEmail, recoveryEmail } from "../api/_lib/mailer.js";
import { backupError } from "../src/lib/backupEmailRules.js";

const env = { VITE_SUPABASE_URL: "https://p.supabase.co", VITE_SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "svc" };
const res = () => ({ statusCode: 200, setHeader() {}, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } });
const json = (b, status = 200) => new Response(JSON.stringify(b), { status });
const fakeMailer = () => { const sent = []; return { sent, send: async (m) => sent.push(m) }; };

// A fake Supabase: a signed-in user, the 163 functions as the server sees them.
function fake({ user = { id: "u1", email: "me@a.com" }, start = { status: "ok", email: "b@x.com" }, verify = { status: "ok" }, owner = [], take = true } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const path = url.replace("https://p.supabase.co", "");
    const body = init.body ? JSON.parse(init.body) : {};
    calls.push({ path, body, method: init.method || "GET" });
    if (path === "/auth/v1/user") return init.headers.Authorization === "Bearer good" ? json(user) : json({}, 401);
    if (path === "/rest/v1/rpc/backup_email_start") return json(start);
    if (path === "/rest/v1/rpc/backup_email_verify") return json(verify);
    if (path === "/rest/v1/rpc/backup_email_remove") return json(null);
    if (path === "/rest/v1/rpc/backup_email_used") return json(null);
    if (path === "/rest/v1/rpc/backup_email_owner") return json(owner);
    if (path === "/rest/v1/rpc/recovery_take") return json(typeof take === "function" ? take(body) : take);
    if (path === "/rest/v1/rpc/notify") return json(null);
    if (path.startsWith("/rest/v1/backup_emails")) return json([{ email: "b@x.com" }]);
    if (path.startsWith("/rest/v1/profiles")) return json([{ username: "sam" }]);
    if (path === "/auth/v1/admin/generate_link") return json({ id: "u1", action_link: "https://p.supabase.co/auth/v1/verify?token=t&type=magiclink" });
    if (path.startsWith("/auth/v1/admin/users/")) return json({ id: "u1" });
    return json({ message: `unexpected ${path}` }, 500);
  };
  return { fetchImpl, calls };
}
const post = (body, auth = "Bearer good", ip = "1.2.3.4") => ({ method: "POST", headers: { authorization: auth, "x-forwarded-for": ip }, body });

test("backup email: needs a signed-in member", async () => {
  const f = fake();
  const r = res();
  await backupHandler({ env, fetchImpl: f.fetchImpl, mailer: fakeMailer() })(post({ action: "start", email: "b@x.com" }, ""), r);
  assert.equal(r.statusCode, 401);
  assert.equal(r.body.error, "not_signed_in");
  const r2 = res();
  await backupHandler({ env, fetchImpl: f.fetchImpl, mailer: fakeMailer() })(post({ action: "start" }, "Bearer stolen"), r2);
  assert.equal(r2.body.error, "not_signed_in");
});

test("backup email: start stores only a hash of the code and emails the code", async () => {
  const f = fake();
  const mail = fakeMailer();
  const r = res();
  await backupHandler({ env, fetchImpl: f.fetchImpl, mailer: mail, makeCode: () => "042917" })(post({ action: "start", email: "B@x.com" }), r);
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.pending_email, "b@x.com");
  const call = f.calls.find((c) => c.path === "/rest/v1/rpc/backup_email_start");
  assert.equal(call.body.p_user, "u1", "the user comes from the session, not the body");
  assert.equal(call.body.p_code_hash, codeHash("u1", "042917"));
  assert.doesNotMatch(JSON.stringify(call.body), /042917/, "the code itself never goes to the database");
  assert.equal(mail.sent[0].to, "b@x.com", "sent to the address the database accepted");
  assert.match(mail.sent[0].text, /042917/);
});

test("backup email: a refusal from the database comes back as its code, and nothing is emailed", async () => {
  for (const status of ["not_confirmed", "same_as_login", "in_use", "bad_email", "wait"]) {
    const mail = fakeMailer();
    const r = res();
    await backupHandler({ env, fetchImpl: fake({ start: { status } }).fetchImpl, mailer: mail })(post({ action: "start", email: "b@x.com" }), r);
    assert.equal(r.body.error, status);
    assert.equal(mail.sent.length, 0, status);
  }
});

test("backup email: a code that fails to send says so", async () => {
  const r = res();
  await backupHandler({ env, fetchImpl: fake().fetchImpl, mailer: { send: async () => { throw new Error("Invalid login: 535"); } } })(post({ action: "start", email: "b@x.com" }), r);
  assert.equal(r.statusCode, 502);
  assert.equal(r.body.error, "email_send_failed");
  assert.match(r.body.detail, /535/);
});

test("backup email: not set up yet (no SMTP) is its own error", async () => {
  const r = res();
  await backupHandler({ env, fetchImpl: fake().fetchImpl })(post({ action: "start", email: "b@x.com" }), r);
  assert.equal(r.statusCode, 503);
  assert.equal(r.body.error, "email_not_configured");
});

test("backup email: verify hashes the typed code the same way", async () => {
  const f = fake({ verify: { status: "bad_code", left: 3 } });
  const r = res();
  await backupHandler({ env, fetchImpl: f.fetchImpl, mailer: fakeMailer() })(post({ action: "verify", code: " 042 917 " }), r);
  assert.equal(f.calls.find((c) => c.path === "/rest/v1/rpc/backup_email_verify").body.p_code_hash, codeHash("u1", "042917"));
  assert.equal(r.statusCode, 400);
  assert.deepEqual([r.body.error, r.body.left], ["bad_code", 3]);
  const short = res();
  await backupHandler({ env, fetchImpl: f.fetchImpl, mailer: fakeMailer() })(post({ action: "verify", code: "12" }), short);
  assert.equal(short.body.error, "bad_code");
});

test("backup email: make it the sign-in email swaps the account's email and clears the backup", async () => {
  const f = fake();
  const r = res();
  await backupHandler({ env, fetchImpl: f.fetchImpl, mailer: fakeMailer() })(post({ action: "make_login" }), r);
  assert.equal(r.statusCode, 200);
  const put = f.calls.find((c) => c.path === "/auth/v1/admin/users/u1");
  assert.deepEqual(put.body, { email: "b@x.com", email_confirm: true });
  assert.ok(f.calls.some((c) => c.path === "/rest/v1/rpc/backup_email_remove"));
  assert.ok(f.calls.some((c) => c.path === "/rest/v1/rpc/notify" && c.body.p_kind === "security"), "an alert says it changed");
});

test("backup email: unknown actions are refused", async () => {
  const r = res();
  await backupHandler({ env, fetchImpl: fake().fetchImpl, mailer: fakeMailer() })(post({ action: "make_admin" }), r);
  assert.equal(r.body.error, "bad_action");
});

test("recover: a matching backup email gets a sign-in link; the account gets an alert", async () => {
  const f = fake({ owner: [{ user_id: "u1", login_email: "me@a.com", backup_email: "b@x.com" }] });
  const mail = fakeMailer();
  const r = res();
  await recoverHandler({ env, fetchImpl: f.fetchImpl, mailer: mail })(post({ email: " B@X.com " }, ""), r);
  assert.equal(r.statusCode, 200);
  assert.deepEqual(r.body, { status: "ok" });
  const gen = f.calls.find((c) => c.path === "/auth/v1/admin/generate_link");
  assert.deepEqual(gen.body, { type: "magiclink", email: "me@a.com" }, "the link signs into the real account");
  assert.equal(mail.sent[0].to, "b@x.com", "but it goes to the backup inbox only");
  assert.match(mail.sent[0].html, /verify\?token=t/);
  assert.match(mail.sent[0].text, /@sam/);
  assert.ok(f.calls.some((c) => c.path === "/rest/v1/rpc/notify"));
});

test("recover: no match looks exactly like a match, and nothing is sent", async () => {
  const f = fake({ owner: [] });
  const mail = fakeMailer();
  const r = res();
  await recoverHandler({ env, fetchImpl: f.fetchImpl, mailer: mail })(post({ email: "nobody@x.com" }, ""), r);
  assert.equal(r.statusCode, 200);
  assert.deepEqual(r.body, { status: "ok" });
  assert.equal(mail.sent.length, 0);
  assert.ok(!f.calls.some((c) => c.path === "/auth/v1/admin/generate_link"));
});

test("recover: limits by network and by address, before looking anything up", async () => {
  const f = fake({ take: (b) => !b.p_key.startsWith("recover:") });
  const r = res();
  await recoverHandler({ env, fetchImpl: f.fetchImpl, mailer: fakeMailer() })(post({ email: "b@x.com" }, ""), r);
  assert.equal(r.statusCode, 429);
  assert.equal(r.body.error, "too_many_tries");
  assert.ok(!f.calls.some((c) => c.path === "/rest/v1/rpc/backup_email_owner"));
  const keys = f.calls.filter((c) => c.path === "/rest/v1/rpc/recovery_take").map((c) => c.body);
  assert.deepEqual(keys.map((k) => [k.p_key, k.p_max]), [["recover-ip:1.2.3.4", 10], ["recover:b@x.com", 3]]);
});

test("recover: junk isn't an email", async () => {
  const r = res();
  await recoverHandler({ env, fetchImpl: fake().fetchImpl, mailer: fakeMailer() })(post({ email: "not-an-email" }, ""), r);
  assert.equal(r.body.error, "bad_email");
  const r2 = res();
  await recoverHandler({ env, fetchImpl: fake().fetchImpl, mailer: fakeMailer() })({ method: "GET", headers: {} }, r2);
  assert.equal(r2.statusCode, 405);
});

test("mailer: needs SMTP_USER and SMTP_PASS; Gmail by default; no file or URL reading", () => {
  assert.equal(mailConfig({}).error, "email_not_configured");
  const c = mailConfig({ SMTP_USER: "tunr@gmail.com", SMTP_PASS: "app-pass" });
  assert.deepEqual([c.host, c.port, c.secure, c.from], ["smtp.gmail.com", 465, true, '"TUNR" <tunr@gmail.com>']);
  let made;
  createMailer({ SMTP_USER: "a@b.c", SMTP_PASS: "p" }, (cfg) => ((made = cfg), { sendMail: async () => {} }));
  assert.equal(made.disableFileAccess, true);
  assert.equal(made.disableUrlAccess, true);
});

test("mailer: emails say what they're for and escape what goes in them", () => {
  assert.match(codeEmail("123456").subject, /123456/);
  assert.match(codeEmail("123456").text, /15 minutes/);
  const e = recoveryEmail('https://x.co/?a=1&b="2"', "<b>sam</b>");
  assert.doesNotMatch(e.html, /<b><b>sam/);
  assert.match(e.html, /&amp;b=&quot;2&quot;/);
});

test("backup email errors are in plain words", () => {
  assert.match(backupError({ error: "same_as_login" }), /already your sign-in email/);
  assert.match(backupError({ error: "in_use" }), /another TUNR account/);
  assert.match(backupError({ error: "bad_code", left: 1 }), /1 try left/);
  assert.match(backupError({ error: "bad_code", left: 3 }), /3 tries left/);
  assert.match(backupError({ error: "expired" }), /15 minutes/);
  assert.match(backupError({ error: "email_not_configured" }, "Couldn't send the code."), /^Couldn't send the code\. \(TUNR can't send emails yet/);
  assert.match(backupError({ error: "network" }, "Couldn't send the code."), /no connection/);
  assert.match(backupError({ error: "backup_failed", detail: "permission denied for table backup_emails" }, "Couldn't send the code."), /you don't have access to that/);
  assert.doesNotMatch(backupError({ error: "backup_failed", detail: "permission denied for table backup_emails" }), /table/);
});
