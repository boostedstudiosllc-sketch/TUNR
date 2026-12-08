import test from "node:test";
import assert from "node:assert/strict";
import { backupError } from "../src/lib/backupEmailRules.js";
import { errorReason, looksTechnical } from "../src/lib/errors.js";

test("recovery errors never show server setup names to signed-out members", () => {
  const what = "Couldn't send the sign-in link.";
  const push = backupError({ error: "push_not_configured", detail: "SUPABASE_SERVICE_ROLE_KEY is not set in Vercel" }, what);
  assert.equal(push, "Couldn't send the sign-in link. (TUNR's server isn't set up for this yet)");
  const failed = backupError({ error: "recover_failed", detail: "Resend API 422: invalid from address" }, what);
  assert.match(failed, /server is having trouble/);
  assert.doesNotMatch(failed, /Resend|422/);
  assert.match(backupError({ error: "backup_failed", detail: "boom" }, "Couldn't send the code."), /server is having trouble/);
});

test("setting names and API status codes count as technical", () => {
  assert.ok(looksTechnical("SUPABASE_SERVICE_ROLE_KEY is not set in Vercel"));
  assert.ok(looksTechnical("SMTP_PASS missing"));
  assert.ok(looksTechnical("Resend API 422: invalid from address"));
  assert.equal(errorReason("SUPABASE_SERVICE_ROLE_KEY is not set"), "something went wrong on our side");
  assert.ok(!looksTechnical("That code isn't right"));
});
