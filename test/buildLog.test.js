import { test } from "node:test";
import assert from "node:assert/strict";
import { LOG_CATS, logCat, costText, milesText, dayText, byYear, parseCost, entryProblem, logError } from "../src/lib/buildLogRules.js";

test("categories: the build sheet's, plus maintenance", () => {
  assert.equal(LOG_CATS.at(-1)[0], "maintenance");
  assert.equal(logCat("engine").name, "Engine & power");
  assert.equal(logCat("nonsense").id, "other");
});

test("money, miles and dates", () => {
  assert.equal(costText(65000), "$650");
  assert.equal(costText(125050), "$1,250.50");
  assert.equal(costText(null), "");
  assert.equal(milesText(41000), "41,000 mi");
  assert.equal(dayText("2026-11-01"), "Nov 1, 2026");
  assert.equal(parseCost("$1,250.50"), 125050);
  assert.equal(parseCost(""), null);
  assert.ok(Number.isNaN(parseCost("a lot")));
  assert.ok(Number.isNaN(parseCost("12.345")));
});

test("the timeline groups by year, newest first", () => {
  const g = byYear([{ done_on: "2026-11-01" }, { done_on: "2026-02-01" }, { done_on: "2025-07-04" }]);
  assert.deepEqual(g.map((x) => [x.year, x.entries.length]), [["2026", 2], ["2025", 1]]);
  assert.deepEqual(byYear([]), []);
});

test("the form says what's wrong before saving", () => {
  const ok = { done_on: "2026-11-01", title: "Coilovers", category: "suspension", mileage: "41000", cost: "1,250" };
  assert.equal(entryProblem(ok, "2026-11-30"), "");
  assert.match(entryProblem({ ...ok, done_on: "2026-12-25" }, "2026-11-30"), /not in the future/);
  assert.match(entryProblem({ ...ok, title: "x" }, "2026-11-30"), /what was done/);
  assert.match(entryProblem({ ...ok, mileage: "41k" }, "2026-11-30"), /mileage/);
  assert.match(entryProblem({ ...ok, cost: "free-ish" }, "2026-11-30"), /dollar amount/);
  assert.match(logError("bad_shop"), /Type its name/);
  assert.equal(logError("weird"), "Couldn't save that entry. (weird)");
});
