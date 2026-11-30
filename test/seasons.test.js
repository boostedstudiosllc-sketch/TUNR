import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { seasonOf, seasonTimeLine, prizeLine, myLine } from "../src/lib/seasonRules.js";

test("seasons follow the calendar, winter named for both years", () => {
  assert.deepEqual(seasonOf("2026-12-01"), { key: "2026-27-winter", name: "Winter 2026–27", starts: "2026-12-01", ends: "2027-02-28" });
  assert.equal(seasonOf("2027-02-15").name, "Winter 2026–27", "January and February belong to the winter that started in December");
  assert.equal(seasonOf("2028-01-10").ends, "2028-02-29", "leap years");
  assert.equal(seasonOf("2026-11-30").name, "Fall 2026");
  assert.deepEqual(seasonOf("2027-04-20"), { key: "2027-spring", name: "Spring 2027", starts: "2027-03-01", ends: "2027-05-31" });
  assert.equal(seasonOf("2027-08-31").key, "2027-summer");
  assert.equal(seasonOf("2099-12-31").name, "Winter 2099–00", "the century rolls over");
});

test("the app and the database agree on the seasons", () => {
  const sql = readFileSync(new URL("../supabase/migrations/141_seasons.sql", import.meta.url), "utf8");
  for (const s of ["winter", "spring", "summer", "fall"]) assert.ok(sql.includes(`'${s}'`));
  assert.match(sql, /mo in \(12, 1, 2\)/, "winter is Dec–Feb in both");
});

test("words on the board", () => {
  assert.equal(seasonTimeLine({ ends: "2027-02-28", days_left: 90 }), "Ends Feb 28 · 90 days left");
  assert.equal(seasonTimeLine({ ends: "2027-02-28", days_left: 1 }), "Last day! Ends Feb 28");
  assert.equal(seasonTimeLine({ ends: "2026-11-30", finished: true }), "Ended Nov 30");
  assert.equal(prizeLine({ reward_text: "A TUNR hat", reward_points: 150 }), "Prize for #1: A TUNR hat + 150 points");
  assert.equal(prizeLine({ reward_text: null, reward_points: 100 }), "Prize for #1: 100 points");
  assert.equal(prizeLine({ reward_text: null, reward_points: 0 }), "");
  assert.equal(myLine({ rank: 4, checkins: 6 }), "You're #4 with 6 meets.");
  assert.equal(myLine({ rank: 1, checkins: 1 }), "You're #1 with 1 meet.");
  assert.match(myLine(null), /Check in at a meet/);
});
