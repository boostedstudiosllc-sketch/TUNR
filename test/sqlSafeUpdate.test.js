import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

// Supabase runs app requests with safeupdate on: a DELETE or UPDATE with no
// WHERE is refused ("DELETE requires a WHERE clause"), even inside a function.
// The local test database doesn't have it, so check the SQL itself: the
// latest version of every function must give each DELETE/UPDATE a WHERE.
const DIR = new URL("../supabase/migrations/", import.meta.url);

function latestFunctions() {
  const latest = new Map();
  for (const file of readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort()) {
    const sql = readFileSync(new URL(file, DIR), "utf8");
    const re = /create\s+or\s+replace\s+function\s+([\w.]+)\s*\([^)]*\)[\s\S]*?\$(\w*)\$([\s\S]*?)\$\2\$/gi;
    for (const m of sql.matchAll(re)) latest.set(m[1].toLowerCase(), { file, body: m[3] });
  }
  return latest;
}

export function unguardedWrites(body) {
  return body
    .replace(/--[^\n]*/g, "")
    .split(";")
    .map((s) => s.replace(/\s+/g, " ").trim().toLowerCase())
    // The statement may follow begin / then / else / loop in the same piece.
    .map((s) => s.match(/(?:^|\b(?:begin|then|else|loop)\s+)((?:update|delete)\b.*)$/)?.[1])
    .filter((s) => s && !/\bwhere\b/.test(s));
}

test("the checker spots a bare delete and lets a guarded one through", () => {
  assert.deepEqual(unguardedWrites("begin delete from _standing; end"), ["delete from _standing"]);
  assert.deepEqual(unguardedWrites("delete from _standing where true; update t set a = 1 where id = 2;"), []);
  assert.deepEqual(unguardedWrites("update t set a = 1; -- where in a comment doesn't count"), ["update t set a = 1"]);
  assert.deepEqual(unguardedWrites("if x then delete from t; end if; select 1 from t for update;"), ["delete from t"]);
  assert.deepEqual(unguardedWrites("create table x (id int references y on delete cascade);"), []);
});

test("every function's DELETE and UPDATE has a WHERE (the live server refuses them otherwise)", () => {
  const fns = latestFunctions();
  assert.ok(fns.has("public.profile_standing"), "found the functions");
  const bad = [...fns].flatMap(([name, { file, body }]) => unguardedWrites(body).map((s) => `${name} (${file}): ${s}`));
  assert.deepEqual(bad, []);
});
