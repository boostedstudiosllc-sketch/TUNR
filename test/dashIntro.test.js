import test from "node:test";
import assert from "node:assert/strict";
import { INTRO_TIMING, introSeen, markIntroSeen } from "../src/lib/dashIntro.js";

const memory = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
};

test("the intro plays once per phone", () => {
  const s = memory();
  assert.equal(introSeen(s), false);
  markIntroSeen(s);
  assert.equal(introSeen(s), true);
});

test("blocked storage: it doesn't replay forever, and saving doesn't crash", () => {
  const blocked = { getItem: () => { throw new Error("SecurityError"); }, setItem: () => { throw new Error("SecurityError"); } };
  assert.equal(introSeen(blocked), true);
  assert.doesNotThrow(() => markIntroSeen(blocked));
});

test("the steps happen in order and it's over in about three seconds", () => {
  const t = INTRO_TIMING;
  assert.ok(t.lightAt < t.zoomAt && t.zoomAt < t.fadeAt && t.fadeAt < t.doneAt);
  assert.ok(t.zoomAt + t.zoomMs <= t.fadeAt + 200, "the zoom finishes as the fade starts");
  assert.ok(t.doneAt <= 3500, "short: people came for meets");
});
