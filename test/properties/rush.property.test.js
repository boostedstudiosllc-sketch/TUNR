// TUNR Rush: the server pays on its own replay of a run (066), so the replay
// must match what the phone played exactly, for any course and any driver.
// Bugs covered (docs/BUG_INVENTORY.md): the freeze fix (ade7fb5) changed
// how frames catch up and promised "run results and the server's replay are
// unchanged"; lane shuffles that differed between browsers; a ⏱ grabbed on
// the last step timing the run out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fc, check } from "./_fc.js";
import { newGame, tick, replay, seededRand, validMoves, step, STEP, DEFAULT_LEVELS, LEVEL_IDS, DEFAULT_RULES } from "../../src/lib/rushEngine.js";

function drive(g, rand, skill, maxSteps) {
  while (!g.over && g.stepNo < maxSteps) {
    const dirs = [];
    const r = rand();
    if (r < skill) dirs.push(rand() < 0.5 ? -1 : 1);
    if (r < skill / 10) dirs.push(rand() < 0.5 ? -1 : 1); // two taps in one step
    tick(g, dirs);
  }
  return g;
}

test("any run replays exactly from its seed and moves, whatever the look-only random source on the phone", async () => {
  await check(
    fc.property(fc.integer({ min: 1, max: 2 ** 31 - 1 }), fc.constantFrom(...LEVEL_IDS), fc.integer(), fc.double({ min: 0, max: 0.5, noNaN: true }), (seed, level, driverSeed, skill) => {
      const maxSteps = 900 / STEP;
      const played = drive(newGame(seededRand(seed), DEFAULT_LEVELS[level], seededRand(driverSeed ^ 0x5bd1e995)), seededRand(driverSeed), skill, maxSteps);
      assert.ok(validMoves(played.log), "the phone's own log always passes the server's check");
      const again = replay(seed, DEFAULT_LEVELS[level], played.log, maxSteps);
      for (const k of ["dist", "stepNo", "crashes", "pickups", "boosts", "over", "timeLeft"]) assert.equal(again[k], played[k], `${k} (seed ${seed}, ${level})`);
      return true;
    }),
    30
  );
});

test("the server's move check: any list it accepts replays without error and ends within the step limit", async () => {
  const moves = fc.array(fc.tuple(fc.nat({ max: 3000 }), fc.constantFrom(1, -1)), { maxLength: 200 }).map((m) => m.sort((a, b) => a[0] - b[0]));
  await check(
    fc.property(fc.integer({ min: 1, max: 2 ** 31 - 1 }), moves, (seed, m) => {
      assert.ok(validMoves(m));
      const g = replay(seed, DEFAULT_LEVELS.medium, m, 3000);
      assert.ok(g.stepNo <= 3000 && g.lane >= 0 && g.lane <= 2 && Number.isFinite(g.dist));
      return true;
    }),
    40
  );
  await check(
    fc.property(fc.anything(), (junk) => {
      if (!Array.isArray(junk)) assert.equal(validMoves(junk), false);
      return true;
    }),
    300
  );
});

test("a ⏱ grabbed on the last moment always keeps the run going", async () => {
  await check(
    fc.property(fc.integer({ min: 1, max: 1e6 }), fc.double({ min: 1e-6, max: STEP, noNaN: true }), fc.double({ min: 0, max: 0.03, noNaN: true }), (seed, left, z) => {
      const g = newGame(seededRand(seed), { ...DEFAULT_RULES, traffic: 0 });
      g.objects = [{ at: g.dist + 0.5, z, lane: Math.round(g.laneX), kind: "clock" }];
      g.timeLeft = left;
      const ev = step(g, STEP);
      if (ev.includes("pickup")) assert.equal(g.over, false, `left ${left}, z ${z}`);
      return true;
    }),
    300
  );
});
