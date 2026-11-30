import { test } from "node:test";
import assert from "node:assert/strict";
import { REASONS, repLine, repTone, LOT_KINDS, lotAlertText, rateError } from "../src/lib/meetRatingRules.js";

test("a host's reputation in words", () => {
  assert.equal(repLine({ shown: true, percent: 92, ratings: 48 }), "👍 92% · 48 ratings");
  assert.equal(repLine({ shown: false, percent: 100, ratings: 3 }), "New host: not enough ratings yet", "under 5 ratings isn't a score");
  assert.equal(repLine(null), "New host: not enough ratings yet");
  assert.equal(repTone({ shown: true, percent: 85 }), "good");
  assert.equal(repTone({ shown: true, percent: 70 }), "ok");
  assert.equal(repTone({ shown: true, percent: 40 }), "bad");
  assert.equal(repTone({ shown: false }), "new");
  assert.deepEqual(REASONS.map((r) => r[0]), ["empty", "shut_down", "reckless", "wrong_info", "other"], "the same reasons the database takes");
});

test("lot alerts say what to do", () => {
  assert.deepEqual(LOT_KINDS.map((k) => k[0]), ["police", "move", "ending", "custom"]);
  const p = lotAlertText({ kind: "police" });
  assert.ok(p.urgent);
  assert.match(p.body, /Leave calmly/);
  assert.match(lotAlertText({ kind: "move", place: "Kroger lot" }).title, /Moving to Kroger lot/);
  assert.match(lotAlertText({ kind: "move" }).body, /legal speeds/);
  assert.equal(lotAlertText({ kind: "custom", message: "Food truck's here" }).body, "Food truck's here");
  assert.match(rateError("not_there"), /checked in/);
  assert.match(rateError("too_soon"), /Wait a few minutes/);
  assert.equal(rateError("weird"), "Couldn't do that. (weird)");
  assert.match(rateError("unconfirmed"), /Confirm your email/, "accounts that haven't confirmed can't rate or send (151)");
  assert.match(rateError("not_found"), /isn't listed/, "a taken-down meet can't send lot alerts (151)");
});
