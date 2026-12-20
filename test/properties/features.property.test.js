// Feature switches and slow rollouts (166/168), and the dashboard intro (170).
// Bugs covered (docs/BUG_INVENTORY.md): rollouts that must only ever add
// people (2cf36ac), the intro playing while switched off because the
// switches hadn't loaded (5ba8686), the intro replaying on every screen or
// only once per phone (c183de5), the save-failure wording (24a0366),
// convoy buttons shown while convoy was off (2049d3e: everything follows
// the switch).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fc, check, uuid } from "./_fc.js";
import { FEATURE_KEYS, STAGES, CORE_ON, stageOf, rowFor, isOnFor, flagsFrom, stagesFrom, corePreset, bucket, saveFailMessage } from "../../src/lib/featureRules.js";
import { introPlan, introSeen, markIntroSeen } from "../../src/lib/dashIntro.js";

const STAGE_IDS = STAGES.map((s) => s.id);
const rank = (stage) => STAGE_IDS.indexOf(stage);
const key = fc.constantFrom(...FEATURE_KEYS);
const stage = fc.constantFrom(...STAGE_IDS);
const viewer = fc.oneof(fc.constant(null), fc.record({ id: uuid, isAdmin: fc.boolean() }));
const member = uuid.map((id) => ({ id, isAdmin: false }));
// Whatever a feature_flags row can hold (168's checks: audience is one of
// three, percent 1-100), plus rows saved before 168 (no audience or percent).
const anyRow = fc.oneof(
  fc.record({ id: key, enabled: fc.boolean(), audience: fc.constantFrom("everyone", "admins", "some"), percent: fc.integer({ min: 1, max: 100 }) }),
  fc.record({ id: key, enabled: fc.boolean() })
);

test("a stage saved and read back is the same stage", async () => {
  await check(fc.property(key, stage, (k, s) => stageOf(rowFor(k, s)) === s), 200);
});

test("moving a feature up the stages only ever adds people: whoever sees it at one stage sees it at every later one", async () => {
  await check(
    fc.property(key, stage, stage, viewer, (k, a, b, v) => {
      const [lo, hi] = rank(a) <= rank(b) ? [a, b] : [b, a];
      if (isOnFor(rowFor(k, lo), v)) assert.ok(isOnFor(rowFor(k, hi), v), `${k}: on at ${lo} but off at ${hi} for ${JSON.stringify(v)}`);
      return true;
    }),
    3000
  );
});

test("each stage means what it says: OFF hides it from everyone, ADMINS shows only admins, ALL shows everyone, signed-out visitors only see ALL", async () => {
  await check(
    fc.property(key, stage, viewer, (k, s, v) => {
      const on = isOnFor(rowFor(k, s), v);
      if (s === "off") assert.equal(on, false);
      else if (s === "everyone") assert.equal(on, true);
      else if (v?.isAdmin) assert.equal(on, true, "admins see every stage but OFF");
      else if (!v) assert.equal(on, false, "signed out: only ALL");
      else if (s === "admins") assert.equal(on, false);
      return true;
    }),
    2000
  );
});

test("a member's place in a rollout is fixed (the same every time) and in 0-99", async () => {
  await check(
    fc.property(key, member, (k, v) => {
      const b = bucket(v.id, k);
      assert.ok(Number.isInteger(b) && b >= 0 && b < 100);
      assert.equal(bucket(v.id, k), b);
      for (const s of ["10", "25", "50"]) assert.equal(isOnFor(rowFor(k, s), v), b < Number(s));
      return true;
    }),
    1000
  );
});

test("a percentage rollout reaches about that share of members, and different features pick different people", async () => {
  // Deterministic sample: 4,000 made-up member ids.
  const ids = await fc.sample(uuid, { numRuns: 4000, seed: 7 });
  for (const k of FEATURE_KEYS) {
    for (const pct of [10, 25, 50]) {
      const share = ids.filter((id) => bucket(id, k) < pct).length / ids.length;
      assert.ok(Math.abs(share - pct / 100) < 0.04, `${k} at ${pct}%: ${(share * 100).toFixed(1)}%`);
    }
  }
  const a = ids.filter((id) => bucket(id, "convoy") < 10);
  const overlap = a.filter((id) => bucket(id, "messages") < 10).length / a.length;
  assert.ok(overlap < 0.3, `the same people first for every feature (${overlap})`);
});

test("any saved rows: an unsaved feature is on, unknown rows are ignored, and every feature gets an answer", async () => {
  await check(
    // Unknown ids: anything 166's check lets an admin save (^[a-z][a-z_]{1,39}$).
    fc.property(fc.array(fc.oneof(anyRow, fc.record({ id: fc.oneof(fc.stringMatching(/^[a-z][a-z_]{1,39}$/), fc.constantFrom("constructor", "old_feature")), enabled: fc.boolean() }), fc.constant(null)), { maxLength: 12 }), viewer, (rows, v) => {
      const flags = flagsFrom(rows, v);
      const stages = stagesFrom(rows);
      assert.deepEqual(Object.keys(flags).sort(), [...FEATURE_KEYS].sort());
      for (const k of FEATURE_KEYS) {
        assert.equal(typeof flags[k], "boolean");
        // A named stage, or a share 1-99% set by hand (the table allows any percent).
        assert.ok(STAGE_IDS.includes(stages[k]) || (/^\d{1,2}$/.test(stages[k]) && Number(stages[k]) >= 1), `${k}: ${stages[k]}`);
        const last = [...rows].reverse().find((r) => r && r.id === k);
        if (!last) assert.equal(flags[k], true, `${k} has no row: on`);
        else assert.equal(flags[k], isOnFor(last, v));
      }
      return true;
    }),
    1000,
    // Found by this test: "constructor" is on every object, so `id in flags` let it in.
    [[[{ id: "constructor", enabled: false }], null]]
  );
});

test("CORE ONLY leaves exactly the core features on, for every viewer", async () => {
  await check(
    fc.property(viewer, (v) => {
      const flags = flagsFrom(corePreset(), v);
      for (const k of FEATURE_KEYS) assert.equal(flags[k], CORE_ON.includes(k), k);
      return true;
    }),
    100
  );
});

test("the dashboard intro never plays while its switch is off for this viewer or not loaded yet, and never twice in one visit", async () => {
  await check(
    fc.property(fc.option(anyRow.map((r) => ({ ...r, id: "dash_intro" }))), fc.boolean(), fc.boolean(), viewer, (row, seen, reducedMotion, v) => {
      const plan = introPlan({ row, seen, reducedMotion, viewer: v });
      assert.ok(["play", "skip", "wait"].includes(plan));
      if (plan === "play") {
        assert.ok(row, "never on a guess before the switches load");
        assert.equal(isOnFor(row, v), true, "never while it's off for them");
        assert.ok(!seen && !reducedMotion, "not again this visit, and not with reduce motion");
      }
      if (seen || reducedMotion) assert.equal(plan, "skip");
      if (!seen && !reducedMotion && !row) assert.equal(plan, "wait");
      return true;
    }),
    1000
  );
});

test("intro storage: once marked it stays seen for the visit, and blocked storage counts as seen (no replay on every screen)", async () => {
  await check(
    fc.property(fc.array(fc.constantFrom("mark", "read"), { maxLength: 6 }), fc.boolean(), (ops, blocked) => {
      const data = new Map();
      const storage = blocked
        ? { getItem() { throw new Error("SecurityError"); }, setItem() { throw new Error("SecurityError"); } }
        : { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) };
      let marked = false;
      for (const op of ops) {
        if (op === "mark") (markIntroSeen(storage), (marked = true));
        else assert.equal(introSeen(storage), blocked || marked);
      }
      return true;
    }),
    300
  );
});

test("a failed save says which (one feature or several), and always ends with a full stop for the reason to follow", async () => {
  await check(
    fc.property(fc.integer({ min: 0, max: 40 }), (n) => {
      const m = saveFailMessage(n);
      assert.match(m, n > 1 ? /those features\.$/ : /that feature\.$/);
      return true;
    }),
    50
  );
});
