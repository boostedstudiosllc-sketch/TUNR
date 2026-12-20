// Errors members see always say why, in plain words (CLAUDE.md), and never
// show table, function or setting names.
// Bugs covered (docs/BUG_INVENTORY.md): recovery errors showing server
// setting names, "API 422" counting as plain (8d4be71); the claim and
// handle rules (2c25978 / 154: "@Some.Crew " vs "some.crew", blank hosts);
// every screen's code → words table falling back to "undefined".
import { test } from "node:test";
import assert from "node:assert/strict";
import { fc, check, NASTY } from "./_fc.js";
import { errorReason, looksTechnical, withReason, friendlyWriteError, technicalReason, onTechnicalError } from "../../src/lib/errors.js";
import { backupError } from "../../src/lib/backupEmailRules.js";
import { claimError, cleanHandle, claimStage } from "../../src/lib/claimRules.js";
import { spotError } from "../../src/lib/carSpotterRules.js";
import { rateError } from "../../src/lib/meetRatingRules.js";
import { logError } from "../../src/lib/buildLogRules.js";
import { lightError } from "../../src/lib/lastLightRules.js";
import { ticketError } from "../../src/lib/ticketRules.js";
import { shopError } from "../../src/lib/localShopRules.js";
import { socialError } from "../../src/lib/socialRules.js";

// What servers, browsers and Postgres really say, mixed and cut up.
const RAW = [
  "permission denied for table vehicles", "new row violates row-level security policy for table \"events\"", "relation \"public.x\" does not exist",
  "column events.foo does not exist", "function public.bar(uuid) does not exist", "duplicate key value violates unique constraint \"rsvps_pkey\"",
  "insert or update on table \"a\" violates foreign key constraint", "null value in column \"title\" violates not-null constraint",
  "invalid input syntax for type uuid: \"x\"", "JWT expired", "Failed to fetch", "NetworkError when attempting to fetch resource.", "Load failed",
  "TypeError: Cannot read properties of undefined (reading 'id')", "x is not a function", "PGRST116", "PGRST301", "PGRST202", "[42501]", "[23505]",
  "SQLSTATE 57014", "canceling statement due to statement timeout", "502 Bad Gateway", "HTTP 500", "status 503", "API 422", "Stripe webhook failed",
  "SUPABASE_SERVICE_ROLE_KEY missing", "SMTP_PASS not set", "GEMINI_API_KEY", "CRON_SECRET", "sk_live_123", "VITE_SUPABASE_URL", "env not configured",
  "Request entity too large", "413", "429 Too Many Requests", "rate limit exceeded", "User denied Geolocation", "POSITION_UNAVAILABLE",
  "meet_cancelled", "rate_limit_flyers", "bad_key", "event_photo_not_ours", "Couldn't save that car. (you don't have access to that)",
  "Couldn't save. (permission denied for table vehicles)", "Couldn't load (relation \"x\" does not exist)", "Can't do that. (PGRST116)",
  "tables", "functions", "columns", "constraints", "That meet is full", "",
];
const rawText = fc.oneof(
  { weight: 4, arbitrary: fc.array(fc.oneof(fc.constantFrom(...RAW), fc.constantFrom(" ", ": ", " (", ")", ". "), fc.string({ maxLength: 6 })), { maxLength: 5 }).map((a) => a.join("")) },
  { weight: 1, arbitrary: fc.string({ maxLength: 400 }) },
  { weight: 1, arbitrary: fc.tuple(fc.integer({ min: 100, max: 160 }), fc.constantFrom(" tables", " functions", " columns", " 4031", " stacks")).map(([n, w]) => "x".repeat(n) + w) }
);
const rawError = fc.oneof(
  rawText,
  fc.record({ message: rawText, code: fc.option(fc.constantFrom("42501", "23505", "PGRST116", "57014", "XX000", "over_request_rate_limit")) }, { requiredKeys: [] }),
  fc.record({ error_description: rawText }),
  fc.record({ status: fc.integer({ min: 0, max: 599 }) }),
  fc.constantFrom(null, undefined, 0, "")
);

// The promise to members (CLAUDE.md): never table, function, code or setting
// names. Written out here rather than imported, so the test doesn't just
// repeat the code's own check.
const DEV = /\b(table|relation|column|function|schema|constraint|syntax|operator|uuid|jsonb|SQLSTATE|postgres|supabase|TypeError|ReferenceError|SyntaxError|undefined|null value|is not a function|Cannot read prop|stack|API key|sk_(test|live)|webhook|VITE_|HTTP \d{3}|status \d{3}|API \d{3})\b|PGRST\w*|\b[A-Z][A-Z0-9]*_[A-Z0-9_]*(KEY|SECRET|TOKEN|URL|PASS)\b|\[[0-9A-Z]{5}\]/i;
const devWords = (t) => DEV.test(String(t || ""));

test("errorReason: whatever went wrong, the reason shown to members is plain words (never a table, function, code or setting name)", async () => {
  onTechnicalError(null);
  await check(
    fc.property(rawError, (e) => {
      const r = errorReason(e);
      assert.equal(typeof r, "string");
      assert.ok(!devWords(r), `${JSON.stringify(e)} → ${JSON.stringify(r)}`);
      assert.ok(r.length <= 300);
      return true;
    }),
    3000,
    // Found by this test: one of our own "Couldn't … (reason)" sentences
    // passed its reason through untranslated, and a long message cut at 140
    // characters could end in a technical word ("tables" → "table").
    [["Couldn't save. (permission denied for table vehicles)"], ["x".repeat(134) + " tables"]]
  );
});

test("errorReason: anything technical goes to the admins' app error log (except no connection)", async () => {
  await check(
    fc.property(rawError, (e) => {
      const logged = [];
      onTechnicalError((detail, shown) => logged.push({ detail, shown }));
      const r = errorReason(e, "Couldn't save.");
      onTechnicalError(null);
      const raw = technicalReason(e);
      if (raw && looksTechnical(raw) && r !== "no connection" && !/^(?:Couldn't|Can't)[^(]*\(.+\)\.?$/.test(raw)) assert.ok(logged.length >= 1, `${raw} was shown as ${r} but not logged`);
      for (const l of logged) assert.ok(!devWords(l.shown), "the log's 'shown' column is what members saw");
      return true;
    }),
    1500
  );
});

test("withReason / friendlyWriteError: the message always starts with what failed and never says undefined", async () => {
  await check(
    fc.property(rawError, fc.constantFrom("Couldn't save that car.", "Couldn't load the meets.", "Couldn't post that."), (e, what) => {
      const a = withReason(what, e);
      assert.ok(a.startsWith(what));
      const b = friendlyWriteError(e, what);
      assert.ok(!/\bundefined\b|\[object Object\]/.test(a + b), `${a} | ${b}`);
      const reason = a.slice(what.length).replace(/^ \(|\)$/g, "");
      if (reason) assert.ok(!devWords(reason), a);
      return true;
    }),
    1500
  );
});

// Codes the server sends (snake_case), known or new.
const code = fc.oneof(
  fc.constantFrom("status_413", "status_502", "status_404", "not_signed_in", "unconfirmed", "rate_limited", "bad_request", "not_found", "owned", "host_reserved", "busy", "in_use", "wait", "bad_code", "email_send_failed", "email_not_configured", "recover_failed", "backup_failed", "push_not_configured", "network", "no_model", "bad_key", "status_413", "too_many_tries"),
  fc.stringMatching(/^[a-z]{2,8}(_[a-z]{2,8}){0,3}$/),
  fc.constantFrom("", null, undefined)
);
// Details as the routes really send them (mailer.js, push.js, help.js, identify-car.js).
const detail = fc.option(fc.constantFrom("SMTP_USER and SMTP_PASS aren't set in Vercel", "VITE_SUPABASE_URL is not set in Vercel", "SUPABASE_SERVICE_ROLE_KEY is not set in Vercel", "GEMINI_API_KEY is not set", "status 502", "SMTP_PASS not set", "Missing credentials for \"PLAIN\"", "API 422", "VITE_SUPABASE_URL missing", "connect ECONNREFUSED", "permission denied for function backup_email_start"));

test("backup email: every answer from the server reads as plain words, with no setting names or API codes (8d4be71)", async () => {
  onTechnicalError(null);
  await check(
    fc.property(code, detail, fc.option(fc.integer({ min: 0, max: 5 })), (c, d, left) => {
      const m = backupError({ error: c, detail: d, left }, "Couldn't add that email.");
      assert.ok(m && !/\bundefined\b|\bnull\b/.test(m), m);
      assert.ok(!devWords(m), `${c} / ${d} → ${m}`);
      return true;
    }),
    1500
  );
});

test("every screen's code → words: something readable for any code, never 'undefined', and a new code still says what failed (or shows the code itself)", async () => {
  const tables = { claimError, spotError, rateError, logError, lightError, ticketError, shopError, socialError };
  await check(
    fc.property(fc.constantFrom(...Object.keys(tables)), code, (name, c) => {
      const m = tables[name](c);
      assert.equal(typeof m, "string");
      assert.ok(m.trim().length > 3, `${name}(${c})`);
      assert.ok(!/\bundefined\b|\[object Object\]/.test(m), `${name}(${c}) → ${m}`);
      // An unknown code may show as itself (CLAUDE.md), but never developer words.
      // (status_NNN is made up on the phone from an HTTP status when a route
      // answered without a code; it shows as "status 502": see the report in
      // docs/BUG_INVENTORY.md, open question 1.)
      if (typeof c === "string" && !devWords(c.replace(/_/g, " "))) assert.ok(!devWords(m.split(c).join("")), `${name}(${c}) → ${m}`);
      return true;
    }),
    1500
  );
});

// Instagram handles as typed, stored, or listed as a meet's host.
const handleText = fc
  .tuple(fc.constantFrom("", "@", "@@", " ", "  "), fc.oneof(fc.stringMatching(/^[A-Za-z0-9._]{1,30}$/), fc.string({ maxLength: 34 }), fc.constantFrom("Some.Crew", "locals_and_legends", "", "a".repeat(31), "evil<b>", "ab cd")), fc.constantFrom("", " ", "\t", "\u00a0"))
  .map((a) => a.join(""));

test("handles: any way a handle is written ('@Some.Crew ', 'some.crew') comes to the same plain handle, or nothing when it isn't one (154)", async () => {
  await check(
    fc.property(handleText, (h) => {
      const c = cleanHandle(h);
      assert.ok(c === "" || /^[a-z0-9._]{1,30}$/.test(c), `${JSON.stringify(h)} → ${c}`);
      assert.equal(cleanHandle(c), c, "cleaning twice changes nothing");
      if (c) {
        assert.equal(cleanHandle(`@${c.toUpperCase()} `), c, "case, @ and spaces don't matter");
        assert.equal(cleanHandle(` ${c}`), c);
      }
      return true;
    }),
    2000
  );
  // Blank hosts match nobody.
  for (const blank of ["", " ", "@", "@ ", null, undefined]) assert.equal(cleanHandle(blank), "");
});

test("the claim sheet always knows which screen to show, for any state the server returns", async () => {
  const state = fc.option(fc.record({ claim: fc.option(fc.record({ status: fc.constantFrom("pending", "approved", "rejected", "cancelled") })), reason: fc.option(fc.constantFrom("owned", "host_reserved", "cancelled", "past", "has_tickets")), claimable: fc.option(fc.boolean()), instant: fc.option(fc.boolean()) }, { requiredKeys: [] }));
  await check(
    fc.property(state, (s) => {
      const stage = claimStage(s);
      assert.ok(["loading", "pending", "yours", "owned", "reserved", "closed", "instant", "rejected", "start"].includes(stage));
      if (s?.claim?.status === "pending") assert.equal(stage, "pending");
      if (stage === "instant" || stage === "start") assert.notEqual(s?.claimable, false, "never offer to claim what can't be claimed");
      return true;
    }),
    500
  );
});
