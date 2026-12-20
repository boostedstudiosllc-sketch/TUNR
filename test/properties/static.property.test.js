// Rules that hold across the whole code base, checked over every case rather
// than an example (each is a "for all" over the files themselves).
// Bugs covered (docs/BUG_INVENTORY.md): reported stories, notes and
// messages showing as "undefined" in Admin reports (7b24281); a feature
// switch key the database would refuse to save (166's id check).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { FEATURE_KEYS } from "../../src/lib/featureRules.js";

const root = new URL("../../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");
const migrations = readdirSync(new URL("supabase/migrations/", root)).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();

// The last migration that sets a check constraint decides what's allowed.
function latestCheck(name) {
  let list = null;
  for (const f of migrations) {
    const sql = read(`supabase/migrations/${f}`);
    const re = new RegExp(`add constraint ${name}\\s+check \\(\\w+ in \\(([^)]*)\\)\\)`, "g");
    for (const m of sql.matchAll(re)) list = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
  }
  return list;
}

test("every kind of thing members can report has a label on the admins' report screen (none shows as undefined)", () => {
  const kinds = latestCheck("community_reports_target_type_check");
  assert.ok(kinds && kinds.length >= 6, `found ${kinds}`);
  const screen = read("src/components/CommunityReports.jsx");
  const type = /const TYPE = \{([^}]*)\}/.exec(screen);
  assert.ok(type, "CommunityReports.jsx has its TYPE labels");
  const labelled = new Set([...type[1].matchAll(/(\w+):\s*"/g)].map((m) => m[1]));
  for (const k of kinds) assert.ok(labelled.has(k), `reports of a ${k} have no label`);
});

test("every feature switch key is one the database accepts (166: ^[a-z][a-z_]{1,39}$), so saving a switch can't fail on its name", () => {
  for (const k of FEATURE_KEYS) assert.match(k, /^[a-z][a-z_]{1,39}$/, k);
  assert.equal(new Set(FEATURE_KEYS).size, FEATURE_KEYS.length, "no key twice");
});
