import test from "node:test";
import assert from "node:assert/strict";
import { FEATURES, FEATURE_KEYS, flagsFrom, corePreset, CORE_ON, onlyOn, offCount, STAGES, stageOf, rowFor, bucket, isOnFor, stagesFrom, saveFailMessage } from "../src/lib/featureRules.js";

test("every feature has a plain name, a group and says what it hides", () => {
  assert.equal(new Set(FEATURE_KEYS).size, FEATURE_KEYS.length, "no duplicate keys");
  for (const f of FEATURES) {
    assert.match(f.key, /^[a-z][a-z_]{1,39}$/, `${f.key} fits the database's rule`);
    assert.ok(f.name && f.group && f.hides, f.key);
  }
});

test("a feature with no saved switch is on; saved ones win; unknown ones are ignored", () => {
  const f = flagsFrom([{ id: "flicks", enabled: false }, { id: "arcade", enabled: true }, { id: "gone_feature", enabled: false }]);
  assert.equal(f.flicks, false);
  assert.equal(f.arcade, true);
  assert.equal(f.forums, true, "never saved: on");
  assert.ok(!("gone_feature" in f));
  assert.equal(offCount(f), 1);
  assert.deepEqual(flagsFrom(null), flagsFrom([]));
});

test("core only switches off everything but the core", () => {
  const rows = corePreset();
  assert.equal(rows.length, FEATURE_KEYS.length, "every switch is saved, so nothing is left to chance");
  const f = flagsFrom(rows);
  for (const k of FEATURE_KEYS) assert.equal(f[k], CORE_ON.includes(k), k);
  for (const k of CORE_ON) assert.ok(FEATURE_KEYS.includes(k), `${k} is a real feature`);
});

test("lists drop the parts whose feature is off", () => {
  const sections = [{ id: "linkups", feature: "linkups" }, { id: "forums", feature: "forums" }, { id: "garage" }];
  assert.deepEqual(onlyOn(sections, { linkups: true, forums: false }).map((s) => s.id), ["linkups", "garage"]);
  assert.deepEqual(onlyOn([["forums", "x"]], { forums: false }, (o) => o[0]), []);
});

test("links into a switched-off feature are caught", async () => {
  const { linkFeature, OFF_MESSAGE } = await import("../src/lib/featureRules.js");
  assert.equal(linkFeature("linkup:12"), "linkups");
  assert.equal(linkFeature("dm:requests"), "messages");
  assert.equal(linkFeature("post:7"), "forums", "a forum post");
  assert.equal(linkFeature("listing-chat:9"), "parts");
  assert.equal(linkFeature("open:shop"), "merch");
  assert.equal(linkFeature("open:membership"), "membership");
  assert.equal(linkFeature("play:rush"), "arcade");
  assert.equal(linkFeature("meet:5"), null, "meets are always on");
  assert.equal(linkFeature("open:setup"), null);
  assert.equal(linkFeature(""), null);
  for (const k of ["linkup:1", "open:help", "biz:3", "convoy:ABC"].map(linkFeature)) assert.ok(FEATURE_KEYS.includes(k), k);
  assert.match(OFF_MESSAGE, /switched off/);
});

test("the launch (167) sets every switch to core only, matching the app's list", async () => {
  const { readFileSync } = await import("node:fs");
  const sql = readFileSync(new URL("../supabase/migrations/167_core_only_launch.sql", import.meta.url), "utf8");
  const rows = [...sql.matchAll(/\('([a-z_]+)', (true|false)\)/g)].map((m) => ({ id: m[1], enabled: m[2] === "true" }));
  // 167 covered the 25 features of the time; later ones (170's effects) have their own migration.
  const then = corePreset().filter((r) => rows.some((x) => x.id === r.id));
  assert.equal(rows.length, 25);
  assert.deepEqual(rows, then.map(({ id, enabled }) => ({ id, enabled })), "same features, same order, core on and the rest off");
  assert.deepEqual(rows.filter((r) => r.enabled).map((r) => r.id).sort(), [...CORE_ON].sort());
});

test("rolling out (168): each stage saves and reads back the same", () => {
  for (const s of STAGES) assert.equal(stageOf(rowFor("forums", s.id)), s.id, s.id);
  assert.equal(stageOf(undefined), "everyone", "never saved: on for all");
  assert.equal(stageOf({ id: "forums", enabled: false }), "off", "a row from before 168");
  assert.equal(stageOf({ id: "forums", enabled: true }), "everyone");
  assert.equal(stageOf({ id: "forums", enabled: false, audience: "admins", percent: 100 }), "off", "off wins over the audience");
  assert.equal(stageOf({ id: "forums", enabled: true, audience: "some", percent: 100 }), "everyone");
  assert.deepEqual(stagesFrom([rowFor("forums", "25"), rowFor("arcade", "off")]).forums, "25");
});

test("rolling out: admins first, then a share of members, signed-out people wait for ALL", () => {
  const admin = { id: "a1", isAdmin: true };
  const member = { id: "m1", isAdmin: false };
  const onlyAdmins = rowFor("forums", "admins");
  assert.equal(isOnFor(onlyAdmins, admin), true);
  assert.equal(isOnFor(onlyAdmins, member), false);
  assert.equal(isOnFor(onlyAdmins, null), false);
  const half = rowFor("forums", "50");
  assert.equal(isOnFor(half, admin), true, "admins are always in");
  assert.equal(isOnFor(half, null), false, "signed out: not until ALL");
  assert.equal(isOnFor(rowFor("forums", "everyone"), null), true);
  assert.equal(isOnFor(rowFor("forums", "off"), admin), false, "off is off, even for admins");
  const f = flagsFrom([onlyAdmins], admin);
  assert.equal(f.forums, true);
  assert.equal(flagsFrom([onlyAdmins], member).forums, false);
});

test("rolling out: the same members each time, each step only adds people, roughly the right share", () => {
  const ids = Array.from({ length: 4000 }, (_, i) => `user-${i}-${(i * 7919) % 1000}`);
  for (const id of ids.slice(0, 50)) assert.equal(bucket(id, "forums"), bucket(id, "forums"), "stable");
  const seen = (pct) => new Set(ids.filter((id) => isOnFor(rowFor("forums", String(pct)), { id })));
  const [ten, quarter, half] = [seen(10), seen(25), seen(50)];
  for (const id of ten) assert.ok(quarter.has(id), "10% are all still in at 25%");
  for (const id of quarter) assert.ok(half.has(id), "25% are all still in at 50%");
  for (const [set, pct] of [[ten, 10], [quarter, 25], [half, 50]]) {
    const share = (set.size / ids.length) * 100;
    assert.ok(Math.abs(share - pct) < 4, `${pct}% target, got ${share.toFixed(1)}%`);
  }
  const other = new Set(ids.filter((id) => isOnFor(rowFor("arcade", "10"), { id })));
  assert.ok([...ten].filter((id) => other.has(id)).length < ten.size * 0.5, "a different 10% for a different feature");
});

test("a failed save says what couldn't change, one feature or several, never 'switch'", () => {
  assert.equal(saveFailMessage(1), "Couldn't change who sees that feature.");
  assert.equal(saveFailMessage(25), "Couldn't change who sees those features.");
  for (const n of [1, 2]) assert.doesNotMatch(saveFailMessage(n), /switch/i);
});

test("the effects (170) started with just admins; 171 put the heat map and intro live and dropped headlights", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (f) => readFileSync(new URL(`../supabase/migrations/${f}`, import.meta.url), "utf8");
  const rows = [...read("170_effect_switches.sql").matchAll(/\('([a-z_]+)', (true|false), '([a-z]+)', (\d+)\)/g)].map((m) => ({ id: m[1], enabled: m[2] === "true", audience: m[3], percent: Number(m[4]) }));
  for (const r of rows) assert.equal(stageOf(r), "admins", `${r.id} started with just admins`);
  const effects = FEATURES.filter((f) => f.group === "EFFECTS").map((f) => f.key).sort();
  assert.deepEqual(effects, ["dash_intro", "meet_heatmap"]);
  const live = read("171_effects_live.sql");
  for (const k of effects) assert.ok(live.includes(`'${k}'`), `${k} goes live in 171`);
  assert.match(live, /audience = 'everyone'/);
  assert.match(live, /delete from public\.feature_flags where id = 'headlights'/, "headlights' switch removed");
  assert.ok(!FEATURE_KEYS.includes("headlights"), "and gone from the app");
  assert.ok(!FEATURE_KEYS.includes("season_swap"), "season swap stays out, as the owner asked");
});
