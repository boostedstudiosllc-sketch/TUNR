import { test } from "node:test";
import assert from "node:assert/strict";
import { claimError, cleanHandle, claimStage, codeSteps } from "../src/lib/claimRules.js";

test("handles are tidied, and anything else isn't a handle", () => {
  assert.equal(cleanHandle(" @Locals_And_Legends "), "locals_and_legends");
  assert.equal(cleanHandle("instagram.com/x"), "");
  assert.equal(cleanHandle("two words"), "");
  assert.equal(cleanHandle(""), "");
});

test("the claim sheet shows the right step", () => {
  assert.equal(claimStage(null), "loading");
  assert.equal(claimStage({ claimable: true }), "start");
  assert.equal(claimStage({ claimable: true, instant: true }), "instant");
  assert.equal(claimStage({ claimable: true, claim: { status: "pending", code: "ABC123", instagram: "x" } }), "pending");
  assert.equal(claimStage({ claimable: true, claim: { status: "rejected" } }), "rejected");
  assert.equal(claimStage({ claimable: false, reason: "owned", claim: { status: "approved" } }), "yours");
  assert.equal(claimStage({ claimable: false, reason: "owned" }), "owned");
  assert.equal(claimStage({ claimable: false, reason: "host_reserved" }), "reserved");
  assert.equal(claimStage({ claimable: false, reason: "has_tickets" }), "closed");
  assert.equal(claimStage({ claimable: false, reason: "past" }), "closed");
});

test("steps and errors say what to do", () => {
  const s = codeSteps("TUNR42", "locals_and_legends");
  assert.match(s[0], /@locals_and_legends/);
  assert.match(s[1], /TUNR42.*bio/);
  assert.match(claimError("host_reserved"), /verified host/);
  assert.match(claimError("owned"), /report the meet/);
  assert.equal(claimError("weird"), "Couldn't claim the meet. (weird)");
  for (const code of ["cancelled", "past", "has_tickets"]) assert.doesNotMatch(claimError(code), /\(/, `${code} has its own words`);
});
