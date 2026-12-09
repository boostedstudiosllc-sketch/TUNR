import test from "node:test";
import assert from "node:assert/strict";
import { FEATURES, FEATURE_KEYS, flagsFrom, corePreset, CORE_ON, onlyOn, offCount } from "../src/lib/featureRules.js";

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
  assert.deepEqual(rows, corePreset(), "same features, same order, core on and the rest off");
  assert.deepEqual(rows.filter((r) => r.enabled).map((r) => r.id).sort(), [...CORE_ON].sort());
});
