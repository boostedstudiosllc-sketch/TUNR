import test from "node:test";
import assert from "node:assert/strict";
import { steerTarget, glide, isIdle, STEER_LIMIT, IDLE_AFTER_MS } from "../src/lib/nightRoad.js";

test("the car steers toward your finger but stays on the road", () => {
  assert.equal(steerTarget(200, 400), 0, "middle: straight ahead");
  assert.equal(steerTarget(250, 400), 50);
  assert.equal(steerTarget(400, 400), 400 * STEER_LIMIT, "far right: as far as the road allows");
  assert.equal(steerTarget(-50, 400), -400 * STEER_LIMIT);
  assert.equal(steerTarget(NaN, 400), 0);
  assert.equal(steerTarget(10, 0), 0, "before the canvas has a size");
});

test("it glides there smoothly, the same on any frame rate", () => {
  const a = glide(0, 100, 1 / 60);
  assert.ok(a > 0 && a < 100);
  let slow = 0;
  let fast = 0;
  for (let i = 0; i < 30; i++) slow = glide(slow, 100, 1 / 30);
  for (let i = 0; i < 60; i++) fast = glide(fast, 100, 1 / 60);
  assert.ok(Math.abs(slow - fast) < 0.01, "30fps and 60fps end up in the same place");
  assert.equal(glide(5, 100, 0), 5, "no time, no move");
  assert.ok(glide(0, 100, 10) < 100, "a long pause (tab in the background) doesn't teleport it");
});

test("with no finger for a while, it goes back to cruising", () => {
  assert.equal(isIdle(0, 1000), true);
  assert.equal(isIdle(1000, 1000 + IDLE_AFTER_MS - 1), false);
  assert.equal(isIdle(1000, 1000 + IDLE_AFTER_MS + 1), true);
});
