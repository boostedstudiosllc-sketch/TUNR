import { test } from "node:test";
import assert from "node:assert/strict";
import { restoreOffer, restoreRules, protectionLine, restoredLine, restoreError } from "../src/lib/pitStopRules.js";

const base = { lost_streak: 12, streak: 0, today_done: false, restore_days: 30, points_cost: 50, points_days: 7, points_ready: true, balance: 120 };
const DEC26 = "2026-12-26T17:00:00Z";

test("a member with the free restore ready sees both ways, and the rules", () => {
  const o = restoreOffer({ ...base, member: true, free_ready: true });
  assert.equal(o.text, "Your 12-day streak ended. You can bring it back:");
  assert.equal(o.free, true);
  assert.deepEqual(o.points, { cost: 50, balance: 120, enough: true });
  assert.equal(o.join, false);
  assert.deepEqual(o.rules, ["TUNR+: 1 free restore once a month, ready now.", "Anyone: 50 points, once a week.", "Works for a streak that ended in the last 7 days."]);
});

test("free restore used: when it's back, and points as the way to get another", () => {
  const o = restoreOffer({ ...base, member: true, free_ready: false, free_at: DEC26 });
  assert.equal(o.free, false);
  assert.ok(o.points.enough);
  assert.equal(o.rules[0], "TUNR+: 1 free restore once a month, back Dec 26.");
  const none = restoreOffer({ ...base, member: true, free_ready: false, free_at: DEC26, points_ready: false, points_at: "2026-12-02T17:00:00Z" });
  assert.equal(none.text, "Your 12-day streak ended. Your next free TUNR+ restore is Dec 26.");
  assert.equal(none.points, null);
  assert.equal(none.rules[1], "Anyone: 50 points, once a week, next Dec 2.");
});

test("not a member: points (if they have enough) and a TUNR+ pitch", () => {
  const o = restoreOffer({ ...base, member: false, balance: 30 });
  assert.equal(o.free, false);
  assert.deepEqual(o.points, { cost: 50, balance: 30, enough: false });
  assert.equal(o.join, true);
  assert.equal(restoreRules({ ...base, member: false })[0], "TUNR+ members get 1 free restore once a month.");
  const off = restoreOffer({ ...base, member: false, points_cost: 0 });
  assert.equal(off.points, null);
  assert.match(off.text, /TUNR\+ members can bring it back once a month/);
});

test("no offer when there's nothing to bring back", () => {
  assert.equal(restoreOffer({ ...base, lost_streak: 0 }), null);
  assert.equal(restoreOffer({ ...base, today_done: true }), null);
  assert.equal(restoreOffer(null), null);
});

test("while a streak is going: the safety net you have", () => {
  const going = { streak: 5, lost_streak: 0, points_cost: 50 };
  assert.match(protectionLine({ ...going, member: true, free_ready: true }), /free TUNR\+ restore is ready/);
  assert.equal(protectionLine({ ...going, member: true, free_ready: false, free_at: DEC26 }), "💜 Free restore used. The next one is back Dec 26; you can still restore with 50 points.");
  assert.equal(protectionLine({ ...going, member: false }), "Miss a day? Bring your streak back for 50 points, or free with TUNR+.");
  assert.equal(protectionLine({ ...going, streak: 1, member: true, free_ready: true }), "", "not on day 1");
});

test("after a restore, what was used", () => {
  assert.equal(restoredLine({ paid: 50, balance: 70 }), "💜 Streak restored for 50 points (70 left). Claim today to keep it going.");
  assert.equal(restoredLine({ paid: 0, free_at: DEC26 }), "💜 Streak restored with your free TUNR+ restore. The next free one is Dec 26. Claim today to keep it going.");
});

test("a restore that didn't go through says why", () => {
  assert.equal(restoreError({ status: "not_enough", cost: 50, balance: 30 }), "That takes 50 points and you have 30.");
  assert.equal(restoreError({ status: "too_soon", free_at: DEC26 }), "You've used your free restore. The next one is Dec 26.");
  assert.match(restoreError({ status: "too_soon", points_at: DEC26 }), /restored with points this week/);
  assert.match(restoreError({ status: "not_member" }), /restore with points instead/);
  assert.equal(restoreError({ status: "weird_one" }), "Couldn't restore your streak. (weird one)");
});
