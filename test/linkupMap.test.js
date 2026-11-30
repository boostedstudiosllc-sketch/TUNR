import { test } from "node:test";
import assert from "node:assert/strict";
import { linkupsForMap } from "../src/lib/linkupTime.js";

const now = new Date("2026-11-30T22:00:00Z");
const at = (h) => new Date(now.getTime() + h * 3600e3).toISOString();
const l = (over) => ({ id: "x", kind: "cruise", visibility: "public", locked: false, cancelled: false, lat: 33.7, lng: -84.4, startsAt: at(1), endsAt: at(3), ...over });

test("the map shows public linkups on now or soon, never private ones", () => {
  const list = [
    l({ id: "soon" }),
    l({ id: "live", startsAt: at(-0.5), endsAt: at(1) }),
    l({ id: "private", visibility: "private" }),
    l({ id: "locked", locked: true }),
    l({ id: "cancelled", cancelled: true }),
    l({ id: "over", startsAt: at(-3), endsAt: at(-1) }),
    l({ id: "no-pin", lat: null }),
    l({ id: "tomorrow-night", startsAt: at(30), endsAt: at(32) }),
  ];
  assert.deepEqual(linkupsForMap(list, { now }).map((x) => x.id), ["soon", "live"]);
});

test("with a time window picked, linkups in that window", () => {
  const list = [l({ id: "soon" }), l({ id: "tomorrow-night", startsAt: at(30), endsAt: at(32) })];
  const window = { start: new Date(now.getTime() + 29 * 3600e3), end: new Date(now.getTime() + 33 * 3600e3) };
  assert.deepEqual(linkupsForMap(list, { now, window }).map((x) => x.id), ["tomorrow-night"]);
  assert.deepEqual(linkupsForMap(null, { now }), []);
});
