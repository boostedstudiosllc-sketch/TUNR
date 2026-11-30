import { test } from "node:test";
import assert from "node:assert/strict";
import { metresBetween, routeMetres, keepFix, simplify, trimEnds, pointAlong, headingOf, frame, milesText, durationText, whenText, funFacts, saveError, resumableDrive } from "../src/lib/driveRules.js";
import { carIconSvg } from "../src/lib/carIcon.js";
import { cardContent } from "../src/lib/shareCard.js";

const line = (n, dLat = 0.0015) => Array.from({ length: n }, (_, i) => [33.7 + i * dLat, -84.39]);

test("distance along a route", () => {
  const d = metresBetween([33.7, -84.39], [33.8, -84.39]);
  assert.ok(Math.abs(d - 11119) < 30, `0.1° of latitude ≈ 11.1 km (got ${d})`);
  assert.ok(Math.abs(routeMetres(line(101)) - 16679) < 50, "the whole route adds up");
  assert.equal(routeMetres([[1, 1]]), 0);
});

test("GPS fixes: blurry, standing still and impossible jumps are skipped", () => {
  const a = { lat: 33.7, lng: -84.39, accuracy: 8, at: 0 };
  assert.equal(keepFix(null, a), true, "the first good fix");
  assert.equal(keepFix(null, { ...a, accuracy: 120 }), false, "blurry");
  assert.equal(keepFix(a, { lat: 33.70005, lng: -84.39, accuracy: 8, at: 2000 }), false, "barely moved");
  assert.equal(keepFix(a, { lat: 33.7005, lng: -84.39, accuracy: 8, at: 3000 }), true, "a car moving normally");
  assert.equal(keepFix(a, { lat: 33.8, lng: -84.39, accuracy: 8, at: 5000 }), false, "11 km in 5 seconds is a glitch");
  assert.equal(keepFix(a, { lat: NaN, lng: 1, at: 1 }), false);
});

test("simplify keeps the shape and the ends, and caps the points", () => {
  const straight = line(500, 0.0001);
  const s = simplify(straight);
  assert.deepEqual(s[0], [33.7, -84.39]);
  assert.deepEqual(s[s.length - 1], straight[straight.length - 1].map((n) => Math.round(n * 1e5) / 1e5));
  assert.equal(s.length, 2, "a straight road needs only its ends");
  const corner = [...line(50, 0.0002), ...Array.from({ length: 50 }, (_, i) => [33.7098, -84.39 + (i + 1) * 0.0002])];
  assert.ok(simplify(corner).length >= 3, "a turn is kept");
  const zigzag = Array.from({ length: 6000 }, (_, i) => [33.7 + i * 0.0001, -84.39 + (i % 2) * 0.001]);
  assert.ok(simplify(zigzag).length <= 2500, "never more than 2,500 points");
});

test("shared routes leave out where you started and stopped", () => {
  const r = line(101); // ~16.7 km, points every ~167 m
  const t = trimEnds(r, 400);
  assert.ok(metresBetween(r[0], t[0]) >= 400, "the start is cut");
  assert.ok(metresBetween(r[r.length - 1], t[t.length - 1]) >= 400, "the end is cut");
  assert.deepEqual(trimEnds(line(4, 0.001), 400), [], "a short drive shares no route at all");
});

test("shared routes stay 400 m from home even when the drive doubles back past it", () => {
  // Home, 250 m down a dead end, turn round, back past home, then 2.5 km away;
  // and the same at the other end (loops the block before parking).
  const step = 0.000225; // ~25 m
  const home = [33.7, -84.39];
  const out = Array.from({ length: 11 }, (_, i) => [home[0] - i * step, home[1]]);
  const back = Array.from({ length: 110 }, (_, i) => [home[0] - (9 - i) * step, home[1]]);
  const r = [...out, ...back];
  const work = r[r.length - 1];
  const loop = Array.from({ length: 10 }, (_, i) => [work[0] + (i + 1) * step, work[1]]).concat(Array.from({ length: 10 }, (_, i) => [work[0] + (9 - i) * step, work[1]]));
  const drive = [...r, ...loop];
  const t = trimEnds(drive, 400);
  assert.ok(t.length > 1, "the middle is still shared");
  for (const p of t) {
    assert.ok(metresBetween(home, p) >= 400, `no shared point within 400 m of the start (${Math.round(metresBetween(home, p))} m)`);
    assert.ok(metresBetween(drive[drive.length - 1], p) >= 400, `nor of the end (${Math.round(metresBetween(drive[drive.length - 1], p))} m)`);
  }
});

test("a drive in progress on this phone only comes back for the same account", () => {
  const d = { userId: "u1", startedAt: 1_000_000, vehicleId: null, points: [[33.7, -84.39]] };
  assert.equal(resumableDrive(d, "u1", 1_000_000 + 60e3), d);
  assert.equal(resumableDrive(d, "u2", 1_000_000 + 60e3), null, "someone else signing in on the phone doesn't see it");
  assert.equal(resumableDrive({ ...d, userId: undefined }, "u1", 1_000_000 + 60e3), null, "an old one with no account isn't shown");
  assert.equal(resumableDrive(d, "u1", 1_000_000 + 13 * 3600e3), null, "nor after 12 hours");
  assert.equal(resumableDrive(null, "u1", 0), null);
});

test("the replay moves along the route at an even pace", () => {
  const r = line(11);
  const mid = pointAlong(r, 0.5);
  assert.ok(Math.abs(mid.lat - 33.7075) < 1e-6);
  assert.ok(Math.abs(mid.heading - 0) < 1, "heading north");
  assert.deepEqual([pointAlong(r, 0).lat, pointAlong(r, 1).lat], [33.7, r[10][0]]);
  assert.ok(Math.abs(headingOf([33.7, -84.39], [33.7, -84.38]) - 90) < 1, "east is 90°");
});

test("frame fits routes into a box", () => {
  const f = frame([line(11)], 100, 100, 10);
  const [x0, y0] = f.project([33.7, -84.39]);
  const [x1, y1] = f.project([33.715, -84.39]);
  assert.ok(y0 > y1, "north is up");
  assert.ok(Math.abs(x0 - x1) < 0.01 && y0 <= 90.01 && y1 >= 9.99);
  assert.equal(frame([], 10, 10), null);
});

test("words: miles, time, when, Georgia comparisons", () => {
  assert.equal(milesText(16679), "10.4 mi");
  assert.equal(milesText(160934), "100 mi");
  assert.equal(durationText(20 * 60000), "20 min");
  assert.equal(durationText(135 * 60000), "2h 15m");
  assert.equal(whenText("2026-08-28T02:10:00Z", "2026-08-28T02:18:00Z"), "Aug 27 · 10:10 PM – 10:18 PM");
  const facts = funFacts(3147, 106);
  assert.ok(facts.some((f) => /trips from Atlanta to Savannah/.test(f)), facts.join(" | "));
  assert.ok(facts.some((f) => /full days behind the wheel/.test(f)), "106 hours ≈ 4.4 days");
  assert.ok(funFacts(30, 2).some((f) => /laps of Road Atlanta/.test(f)), "small totals get small comparisons");
  assert.ok(funFacts(30, 6).some((f) => /Petit Le Mans/.test(f)));
  assert.ok(!facts.join(" ").match(/mph|speed/i), "never about speed");
  assert.deepEqual(funFacts(0, 0), []);
});

test("save errors in plain words", () => {
  assert.match(saveError("not_a_drive"), /GPS glitch/);
  assert.match(saveError("too_short"), /0.2 miles/);
  assert.match(saveError("too_many_miles"), /1,000 miles in 24 hours/);
  assert.equal(saveError("weird_one"), "Couldn't save the drive. (weird one)");
});

test("the car icon takes the car's colour and body, and refuses odd colours", () => {
  assert.match(carIconSvg({ color: "#1E40AF", body: "truck" }), /fill="#1E40AF"/);
  assert.match(carIconSvg({ color: "red\" onload=\"x" }), /fill="#3CABFD"/, "only #RRGGBB colours");
  assert.match(carIconSvg({}), /<svg/);
});

test("share cards for a drive and your totals: miles and time, never speed", () => {
  const card = cardContent("drive", { id: "d1", title: "Sunday cruise", when: "Aug 27 · 10:10 PM – 10:18 PM", miles: "10.4 mi", duration: "20 min", car: "2019 Subaru WRX", route: line(10) }, { origin: "https://tunr.test", now: Date.parse("2026-11-30T17:00:00Z") });
  assert.equal(card.kicker, "MY DRIVE");
  assert.equal(card.sub, "10.4 mi", "miles only: with the time too, the speed could be worked out");
  assert.equal(card.route.length, 10);
  assert.ok(!JSON.stringify(card).match(/mph|speed/i));
  const totals = cardContent("drives", { miles: "3,147", hours: 106, drives: 42, facts: ["49× loops of I-285"], cars: ["2019 Subaru WRX: 2,569 mi"], routes: [line(5)] }, { origin: "https://tunr.test" });
  assert.equal(totals.title, "3,147 miles");
  assert.match(totals.sub, /106 hours behind the wheel · 42 drives/);
  assert.equal(totals.routes, null, "no routes on the totals card (their ends would ring home)");
});
