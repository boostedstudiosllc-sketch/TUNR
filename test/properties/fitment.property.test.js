// "Does it fit MY car?" (fitment.js). test/fitCheckHard.test.js pins ~60
// wordings that were real bugs ("BUG:" there). These are the rules behind
// them, for any wording built from the same pieces.
// Bugs covered (docs/BUG_INVENTORY.md): en dash and non-breaking hyphen in
// "non-adaptive", case and extra spaces, negations ("w/o", "not for",
// "won't fit"), "Auto-dimming" / "Manual seats" read as a gearbox,
// "four-wheel steering" read as AWD, a wrong "fits" when nothing is known.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fc, check } from "./_fc.js";
import { checkFit, bestFit, headlightOf, transmissionOf, drivetrainOf } from "../../src/lib/fitment.js";

const WORDS = [
  "LED", "Adaptive", "adaptive", "non-adaptive", "Non-Adaptive", "xenon", "Bi-Xenon", "HID", "halogen", "Laserlight", "Matrix", "non-matrix",
  "headlights", "headlight", "head lights", "head-lamp", "w/o", "without", "not for", "won't fit", "does not fit", "only", "fits",
  "AFS", "AHL", "manual", "Manual transmission", "automatic", "DCT", "CVT", "xDrive", "AWD", "RWD", "non-xDrive", "4WD",
  "Auto-dimming mirrors", "Auto high beams", "Manual seats", "four-wheel steering", "All-wheel steering", "M Sport", "Non-M Sport",
  "Competition", "package", "(", ")", ",", ".", ";", "/", "&", "and", "or", "G30", "LCI", "pre-LCI",
];
const phrase = fc.array(fc.constantFrom(...WORDS), { minLength: 1, maxLength: 7 }).map((w) => w.join(" "));

// Ways people type the same thing: case, dashes, spaces.
const DASHES = ["-", "\u2010", "\u2011", "\u2012", "\u2013", "\u2014"];
const retype = (s, how) => {
  let t = s;
  if (how.dash) t = t.replace(/-/g, DASHES[how.dash % DASHES.length]);
  if (how.caps === 1) t = t.toUpperCase();
  if (how.caps === 2) t = t.toLowerCase();
  if (how.space) t = t.replace(/ /g, how.space === 1 ? "  " : how.space === 2 ? "\u00a0" : " \t ");
  if (how.bang) t = `${t}!!`;
  return t;
};
const how = fc.record({ dash: fc.nat({ max: 5 }), caps: fc.nat({ max: 2 }), space: fc.nat({ max: 3 }), bang: fc.boolean() });

test("reading a requirement doesn't depend on case, which dash, extra spaces or trailing !!", async () => {
  await check(
    fc.property(phrase, how, (p, h) => {
      const q = retype(p, h);
      assert.deepEqual(headlightOf(q), headlightOf(p), `headlights: ${JSON.stringify(p)} vs ${JSON.stringify(q)}`);
      assert.equal(transmissionOf(q), transmissionOf(p), `gearbox: ${JSON.stringify(p)} vs ${JSON.stringify(q)}`);
      assert.equal(drivetrainOf(q), drivetrainOf(p), `drive: ${JSON.stringify(p)} vs ${JSON.stringify(q)}`);
      return true;
    }),
    1500,
    [["LED headlights (non-adaptive)", { dash: 4, caps: 1, space: 0, bang: false }], ["LED headlights, non-adaptive", { dash: 2, caps: 0, space: 2, bang: false }]]
  );
});

test("features that only sound like a gearbox or AWD are neither", async () => {
  const notGear = fc.constantFrom("Auto-dimming mirrors", "Auto high beams", "Automatic climate control", "Manual seats", "Auto start-stop", "Automatic wipers");
  const notDrive = fc.constantFrom("four-wheel steering", "All-wheel steering", "Integral Active Steering (four-wheel steering)", "rear-wheel steering");
  await check(
    fc.property(notGear, notDrive, how, (g, d, h) => {
      assert.equal(transmissionOf(retype(g, h)), null, g);
      assert.equal(drivetrainOf(retype(d, h)), null, d);
      return true;
    }),
    300
  );
});

const car = fc.record({
  year: fc.integer({ min: 2010, max: 2024 }),
  make: fc.constant("BMW"),
  model: fc.constantFrom("540i", "530i", "M2"),
  trim: fc.option(fc.constantFrom("G30", "F87", "G30 LCI")),
  features: fc.array(phrase, { maxLength: 3 }),
  transmission: fc.option(fc.constantFrom("Manual", "Automatic", "DCT")),
  drivetrain: fc.option(fc.constantFrom("RWD", "AWD")),
}, { requiredKeys: ["year", "make", "model"] });
const listing = fc.record({
  fit_make: fc.constant("BMW"),
  fit_model: fc.option(fc.constantFrom("540i", "530i", "M2")),
  fit_year_from: fc.option(fc.integer({ min: 2010, max: 2024 })),
  fit_year_to: fc.option(fc.integer({ min: 2010, max: 2024 })),
  fit_trim: fc.option(fc.constantFrom("G30", "F87")),
  fit_requires: fc.option(phrase),
  title: fc.option(phrase),
}, { requiredKeys: ["fit_make"] });

test("checkFit: a car the listing's year range leaves out is always a no, never a fits", async () => {
  await check(
    fc.property(listing, car, (l, c) => {
      const from = l.fit_year_from;
      if (!from) return true;
      const to = l.fit_year_to ?? from;
      const r = checkFit(l, c);
      if (c.year < from || c.year > to) assert.equal(r.verdict, "no", JSON.stringify({ l, c, r }));
      return true;
    }),
    1000
  );
});

test("checkFit: when the garage says nothing about headlights, gearbox or drive, a listing that needs one is never 'fits'", async () => {
  const needs = fc.constantFrom("Adaptive LED headlights", "LED headlights (non-adaptive)", "Xenon headlights", "Manual transmission", "DCT only", "xDrive (AWD)", "RWD only");
  await check(
    fc.property(listing, needs, how, (l, need, h) => {
      const c = { year: 2019, make: "BMW", model: l.fit_model || "540i", trim: l.fit_trim || "G30", features: [] };
      const r = checkFit({ ...l, fit_year_from: null, fit_year_to: null, fit_requires: retype(need, h) }, c);
      assert.notEqual(r.verdict, "fits", JSON.stringify({ need: retype(need, h), r }));
      return true;
    }),
    600
  );
});

test("checkFit: retyping the listing and the garage (case, dashes, spaces) never changes the verdict", async () => {
  await check(
    fc.property(listing, car, how, (l, c, h) => {
      const l2 = { ...l, fit_requires: l.fit_requires && retype(l.fit_requires, h), title: l.title && retype(l.title, h) };
      const c2 = { ...c, ...(c.features ? { features: c.features.map((f) => retype(f, h)) } : {}) };
      assert.equal(checkFit(l2, c2).verdict, checkFit(l, c).verdict, JSON.stringify({ l, c, h }));
      return true;
    }),
    1500
  );
});

test("bestFit: the garage's answer is the best of its cars' answers, and adding a car never makes it worse", async () => {
  const RANK = { fits: 3, check: 2, no: 1, unknown: 0 };
  await check(
    fc.property(listing, fc.array(car, { minLength: 1, maxLength: 4 }), car, (l, cars, extra) => {
      const b = bestFit(l, cars);
      const best = Math.max(...cars.map((c) => RANK[checkFit(l, c).verdict]));
      assert.equal(RANK[b.verdict], best);
      assert.ok(RANK[bestFit(l, [...cars, extra]).verdict] >= best);
      return true;
    }),
    500
  );
});
