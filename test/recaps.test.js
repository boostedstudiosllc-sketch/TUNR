import { test } from "node:test";
import assert from "node:assert/strict";
import { makesLine, standingLine, recapDay, parseRecapLink, recapShareData } from "../src/lib/recapRules.js";
import { cardContent } from "../src/lib/shareCard.js";

const R = { status: "ok", event_id: "00000000-0000-0000-0000-0000000c0001", title: "Friday Night Lot", day: "2026-11-27", checkins: 23, going: 40, makes: [{ make: "Subaru", count: 6 }, { make: "Honda", count: 4 }, { make: "BMW", count: 1 }, { make: "Lexus", count: 2 }], cars: [], photos: [{ url: "https://x/p.jpg" }], you_were_there: true, season: { name: "Winter 2026–27", rank: 4, checkins: 6, days_left: 80 } };

test("what came, in words", () => {
  assert.equal(makesLine(R.makes), "6 Subarus, 4 Hondas, 1 BMW and 2 more");
  assert.equal(makesLine([{ make: "Lexus", count: 2 }]), "2 Lexuses");
  assert.equal(makesLine([{ make: "Mazda", count: 1 }, { make: "Audi", count: 2 }]), "1 Mazda and 2 Audis");
  assert.equal(makesLine([]), "");
});

test("your season standing", () => {
  assert.equal(standingLine(R.season), "You're #4 in Winter 2026–27 with 6 meets · 80 days left");
  assert.match(standingLine({ name: "Winter 2026–27", rank: null, checkins: 0 }), /Check in at meets/);
  assert.equal(standingLine(null), "");
});

test("the alert's link opens the right day", () => {
  assert.deepEqual(parseRecapLink(`recap:${R.event_id}:2026-11-27`), { event: R.event_id, day: "2026-11-27" });
  assert.deepEqual(parseRecapLink(`recap:${R.event_id}`), { event: R.event_id, day: null });
  assert.equal(parseRecapLink("recap:../../x"), null);
  assert.equal(recapDay("2026-11-27"), "Friday, Nov 27");
});

test("the share card: how many and what, never who", () => {
  const card = cardContent("recap", recapShareData(R), { origin: "https://tunr.test", now: Date.parse("2026-11-28T15:00:00Z") });
  assert.equal(card.kicker, "I WAS THERE");
  assert.equal(card.title, "Friday Night Lot");
  assert.match(card.sub, /23 cars checked in/);
  assert.match(card.lines.join(" "), /6 Subarus/);
  assert.match(card.lines.join(" "), /#4 this season/);
  assert.equal(card.link, `https://tunr.test/?open=meet:${R.event_id}`);
  assert.equal(card.image, "https://x/p.jpg");
  assert.equal(cardContent("recap", recapShareData({ ...R, you_were_there: false }), { origin: "" }).kicker, "MEET RECAP");
});

test("the cars that came, same models together", async () => {
  const { carsByModel } = await import("../src/lib/recapRules.js");
  assert.deepEqual(carsByModel([{ make: "Subaru", model: "WRX" }, { make: "Honda", model: "Civic" }, { make: "Subaru", model: "WRX" }, {}]), [["Subaru WRX", 2], ["Honda Civic", 1], ["Other", 1]]);
});
