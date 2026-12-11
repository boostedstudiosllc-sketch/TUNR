import test from "node:test";
import assert from "node:assert/strict";
import { heatPoints, heatWeight, HEAT_MAX_WEIGHT, HEAT_PAINT } from "../src/lib/heatmap.js";

test("bigger meets glow more, up to a cap", () => {
  assert.equal(heatWeight({ going: 0 }), 1);
  assert.equal(heatWeight({}), 1, "no count yet still shows");
  assert.ok(heatWeight({ going: 20 }) > heatWeight({ going: 3 }));
  assert.equal(heatWeight({ going: 1e6 }), HEAT_MAX_WEIGHT, "one huge show can't drown out the rest");
  assert.equal(heatWeight({ going: -5 }), 1);
});

test("only meets with a real place make heat; cancelled ones don't", () => {
  const fc = heatPoints([
    { lat: 33.75, lng: -84.39, going: 3 },
    { lat: "34.01", lng: "-84.6" },
    { lat: null, lng: -84 },
    { lat: 0, lng: 0 },
    { lat: 95, lng: -84 },
    { lat: 33.7, lng: -84.4, cancelledAt: "2026-12-01" },
  ]);
  assert.equal(fc.type, "FeatureCollection");
  assert.equal(fc.features.length, 2);
  assert.deepEqual(fc.features[0].geometry.coordinates, [-84.39, 33.75], "lng first, as GeoJSON wants");
  assert.equal(fc.features[1].properties.w, 1);
  assert.deepEqual(heatPoints(null).features, []);
});

test("the heat layer's weight scale matches the cap", () => {
  assert.deepEqual(HEAT_PAINT["heatmap-weight"].slice(-2), [HEAT_MAX_WEIGHT, 1]);
});
