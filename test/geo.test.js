import test from "node:test";
import assert from "node:assert/strict";
import { haversineMiles, formatMiles, withDistances } from "../src/lib/geo.js";

// Downtown Atlanta.
const ATL = { lat: 33.749, lng: -84.388 };
// Town Center at Cobb, Kennesaw — where Caffeine & Octane runs.
const KENNESAW = { lat: 34.0227, lng: -84.588 };

test("computes a known distance to within a mile", () => {
  const miles = haversineMiles(ATL.lat, ATL.lng, KENNESAW.lat, KENNESAW.lng);
  // Straight-line Atlanta -> Kennesaw is a bit over 21 miles.
  assert.ok(miles > 20 && miles < 23, `expected ~21mi, got ${miles}`);
});

test("distance to the same point is zero", () => {
  assert.equal(haversineMiles(ATL.lat, ATL.lng, ATL.lat, ATL.lng), 0);
});

test("distance is symmetric", () => {
  const there = haversineMiles(ATL.lat, ATL.lng, KENNESAW.lat, KENNESAW.lng);
  const back = haversineMiles(KENNESAW.lat, KENNESAW.lng, ATL.lat, ATL.lng);
  assert.ok(Math.abs(there - back) < 1e-9);
});

test("returns null for missing or non-numeric coordinates", () => {
  assert.equal(haversineMiles(null, -84.388, 34.02, -84.58), null);
  assert.equal(haversineMiles(33.749, undefined, 34.02, -84.58), null);
  assert.equal(haversineMiles(33.749, -84.388, "34.02", -84.58), null);
  assert.equal(haversineMiles(NaN, -84.388, 34.02, -84.58), null);
});

test("formats distances by magnitude", () => {
  assert.equal(formatMiles(0.05), "< 0.1 mi");
  assert.equal(formatMiles(0.42), "0.4 mi");
  assert.equal(formatMiles(8.25), "8.3 mi");
  assert.equal(formatMiles(21.4), "21 mi");
  assert.equal(formatMiles(248), "248 mi");
});

test("formatMiles returns null for unusable input", () => {
  assert.equal(formatMiles(null), null);
  assert.equal(formatMiles(undefined), null);
  assert.equal(formatMiles(NaN), null);
  assert.equal(formatMiles(Infinity), null);
});

test("withDistances annotates events when position is known", () => {
  const events = [{ id: "a", lat: KENNESAW.lat, lng: KENNESAW.lng }];
  const [annotated] = withDistances(events, ATL);
  assert.ok(annotated.distanceMi > 20 && annotated.distanceMi < 23);
  assert.match(annotated.distanceLabel, /mi$/);
});

test("withDistances leaves events untouched without a position", () => {
  const events = [{ id: "a", lat: 34.02, lng: -84.58 }];
  assert.equal(withDistances(events, null), events);
  assert.equal(withDistances(events, {}), events);
});

test("withDistances skips events missing coordinates", () => {
  const events = [{ id: "no-coords", lat: null, lng: null }];
  const [result] = withDistances(events, ATL);
  assert.equal(result.distanceMi, undefined);
});

test("directions go to the street address when there is one", async () => {
  const { directionsUrl } = await import("../src/lib/geo.js");
  const url = directionsUrl({ location: "Sweet Auburn BBQ, 1828 Jonesboro Rd", city: "McDonough, GA", lat: 33.46, lng: -84.21 });
  assert.ok(url.includes(encodeURIComponent("Sweet Auburn BBQ, 1828 Jonesboro Rd, McDonough, GA")));
  assert.ok(!url.includes("33.46"));
});

test("directions fall back to the pin, then to nothing", async () => {
  const { directionsUrl } = await import("../src/lib/geo.js");
  assert.ok(directionsUrl({ location: "Historic District", city: "Jekyll Island, GA", lat: 31.06, lng: -81.42 }).endsWith("31.06,-81.42"));
  assert.equal(directionsUrl({ location: "Buford, exact spot posted a week before", city: "Buford, GA", lat: null, lng: null }), null);
  assert.equal(directionsUrl({ location: null, lat: null, lng: null }), null);
});

test("Waze: address first, then the pin, else nothing", async () => {
  const { wazeUrl } = await import("../src/lib/geo.js");
  assert.equal(wazeUrl({ location: "1828 Jonesboro Rd", city: "McDonough, GA", lat: 33.46, lng: -84.21 }), "https://waze.com/ul?q=1828%20Jonesboro%20Rd%2C%20McDonough%2C%20GA&navigate=yes");
  assert.equal(wazeUrl({ location: "Historic District", lat: 31.06, lng: -81.42 }), "https://waze.com/ul?ll=31.06,-81.42&navigate=yes");
  assert.equal(wazeUrl({ place: "QT on Buford Hwy", lat: "33.89", lng: "-84.27" }), "https://waze.com/ul?ll=33.89,-84.27&navigate=yes", "linkups and spots use the pin");
  assert.equal(wazeUrl({ location: "TBA", lat: null, lng: null }), null);
  assert.equal(wazeUrl(null), null);
});

test("the top bar shows your own city, or Georgia", async () => {
  const { cityLine } = await import("../src/lib/geo.js");
  assert.equal(cityLine("Savannah, GA"), "SAVANNAH, GA");
  assert.equal(cityLine("  athens,  ga "), "ATHENS, GA");
  assert.equal(cityLine(""), "GEORGIA");
  assert.equal(cityLine(null), "GEORGIA");
  assert.ok(cityLine("x".repeat(80)).length <= 28);
});
