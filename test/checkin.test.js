import { test } from "node:test";
import assert from "node:assert/strict";
import { checkinMessage } from "../src/lib/checkinRules.js";

test("a check-in too far from the last one says where, when and why", () => {
  const m = checkinMessage({ status: "too_far_apart", prev_title: "Atlanta Meet", miles: 221, minutes: 20 });
  assert.match(m, /checked in at Atlanta Meet 20 min ago, about 221 miles away/);
  assert.match(m, /wasn't counted/);
  assert.match(checkinMessage({ status: "too_far_apart", miles: 90, minutes: 65 }), /at another meet 1 hr 5 min ago/);
});

test("other check-in results stay plain, and unknown ones show their code", () => {
  assert.match(checkinMessage({ status: "too_far", distance_m: 3219 }), /about 2\.0 miles/);
  assert.match(checkinMessage({ status: "daily_limit" }), /3 check-ins in 24 hours/);
  assert.equal(checkinMessage({ status: "new_thing" }), "Couldn't check in. (new_thing)");
  assert.equal(checkinMessage(null), "Couldn't check in. (unknown)");
});
