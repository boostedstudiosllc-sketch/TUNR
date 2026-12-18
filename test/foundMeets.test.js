import { test } from "node:test";
import assert from "node:assert/strict";
import { checkFoundMeets } from "../scripts/check-found-meets.mjs";
import { whenLabel, queueFrom, flagText } from "../src/lib/foundMeetRules.js";

const good = { title: "Macon Night Meet", kind: "meet", starts_local: "2026-12-05T18:00", location: "Macon Mall, Macon, GA", source_url: "https://example.com/e/1", instagram: "@macon.meets" };

test("the finder's file is checked before it reaches the database", () => {
  assert.deepEqual(checkFoundMeets({ meets: [good] }), []);
  assert.deepEqual(checkFoundMeets({}), ['The file needs a "meets" list.']);
  const bad = checkFoundMeets({ meets: [{ ...good, starts_local: "Dec 5 6pm", source_url: "http://x.com", kind: "party", instagram: "not a handle!" }] });
  assert.equal(bad.length, 4);
  assert.match(bad[0], /starts_local must look like/);
  assert.match(bad[1], /https link/);
  assert.match(checkFoundMeets({ meets: [{ ...good, location: "" }] })[0], /needs a location/);
});

test("found meet times read as written (they're already Georgia time)", () => {
  assert.equal(whenLabel("2026-12-05T18:00"), "Sat, Dec 5 · 6:00 PM");
  assert.equal(whenLabel("2026-12-06T09:30"), "Sun, Dec 6 · 9:30 AM");
  assert.equal(whenLabel("2026-12-06T00:05"), "Sun, Dec 6 · 12:05 AM");
});

test("the file can carry corrections to meets already queued", () => {
  const meet = { title: "Corner Lot Meet", starts_local: "2026-12-12T19:00", location: "Lot, Atlanta, GA", source_url: "https://example.com/a" };
  assert.deepEqual(checkFoundMeets({ meets: [meet], corrections: [{ title: "Corner Lot Meet", starts_local: "2026-12-12T19:00", fields: { location: "New Lot, 1 Main St", ends_local: "2026-12-12T22:00", note: "Venue confirmed." } }] }), []);
  assert.deepEqual(checkFoundMeets({ meets: [], corrections: [{ title: "Repeat", starts_local: "2026-12-12T09:00", fields: { dismiss: true } }] }), []);
  assert.match(checkFoundMeets({ meets: [], corrections: [{ title: "Corner Lot Meet", starts_local: "Dec 12", fields: { note: "x" } }] }).join(" "), /starts_local/);
  assert.match(checkFoundMeets({ meets: [], corrections: [{ title: "Corner Lot Meet", starts_local: "2026-12-12T19:00", fields: { status: "added" } }] }).join(" "), /unknown field status/, "only the fields the database function takes");
  assert.match(checkFoundMeets({ meets: [], corrections: [{ title: "Corner Lot Meet", starts_local: "2026-12-12T19:00", fields: { dismiss: "yes" } }] }).join(" "), /dismiss must be true or false/);
  assert.match(checkFoundMeets({ meets: [], corrections: "nope" }).join(" "), /must be a list/);
});

test("flyer pictures and flags in the finder's file are checked (173)", () => {
  const flyer = "https://tunr-gules.vercel.app/flyers/gearbox-dec19.jpg";
  const have = (name) => name === "gearbox-dec19.jpg";
  assert.deepEqual(checkFoundMeets({ meets: [{ ...good, flyer_url: flyer, flag: "One listing only." }] }, { hasFlyer: have }), []);
  assert.match(checkFoundMeets({ meets: [{ ...good, flyer_url: "https://tunr-gules.vercel.app/flyers/missing.jpg" }] }, { hasFlyer: have })[0], /isn't in public\/flyers/);
  assert.match(checkFoundMeets({ meets: [{ ...good, flyer_url: "https://tunr-gules.vercel.app/flyers/../secret.jpg" }] })[0], /must look like/);
  assert.match(checkFoundMeets({ meets: [{ ...good, flyer_url: "javascript:alert(1)" }] })[0], /https link/);
  assert.deepEqual(checkFoundMeets({ meets: [{ ...good, flyer_url: "https://img.example.com/f.jpg" }] }), [], "another site's https picture is allowed");
  assert.match(checkFoundMeets({ meets: [{ ...good, flag: "" }] })[0], /flag must be the reason/);
  assert.match(checkFoundMeets({ meets: [{ ...good, unverified: "yes" }] })[0], /true or false/);
  assert.match(checkFoundMeets({ meets: [{ ...good, details: "x".repeat(601) }] })[0], /under 600/);
});

test("corrections can attach a flyer, flag, confirm or move the start (173)", () => {
  const c = (fields) => checkFoundMeets({ meets: [], corrections: [{ title: "Macon Night Meet", starts_local: "2026-12-05T18:00", fields }] }, { hasFlyer: () => true });
  assert.deepEqual(c({ flyer_url: "https://tunr-gules.vercel.app/flyers/macon.jpg", flag: "Time conflict." }), []);
  assert.deepEqual(c({ confirmed: true, starts_local: "2026-12-05T19:00" }), []);
  assert.match(c({ flag: "x", confirmed: true })[0], /can't flag and confirm/);
  assert.match(c({ starts_local: "7pm" })[0], /new starts_local/);
  assert.match(c({ publish: true })[0], /unknown field publish/, "nothing can publish a meet from the file");
});

test("the review queue starts at today in Georgia, and flagged meets say why", () => {
  assert.equal(queueFrom(new Date("2026-12-18T03:30:00Z")), "2026-12-17T00:00", "still the 17th in Georgia at 10:30 PM");
  assert.equal(queueFrom(new Date("2026-12-18T19:00:00Z")), "2026-12-18T00:00");
  assert.equal(flagText({ unverified: false, flag: null }), null);
  assert.equal(flagText({ unverified: true, flag: "Time conflict: 7 vs 8 PM." }), "Unverified: Time conflict: 7 vs 8 PM.");
  assert.match(flagText({ unverified: true }), /check the source/);
});
