// The Map's 🔥 hot spots (170): where meets bunch up, as a Mapbox heatmap.
// Bigger meets (more people going) glow more, up to a cap so one huge show
// doesn't drown out a city's regular spots.

export const HEAT_MAX_WEIGHT = 6;

export function heatWeight(event) {
  const going = Math.max(0, Number(event?.going) || 0);
  return Math.min(HEAT_MAX_WEIGHT, 1 + Math.log2(1 + going));
}

const goodCoord = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);

// Meets → GeoJSON for the heatmap source. Cancelled meets and ones with no
// real place are left out.
export function heatPoints(events) {
  const features = [];
  for (const e of events || []) {
    const lat = Number(e?.lat);
    const lng = Number(e?.lng);
    if (e?.lat == null || e?.lng == null || !goodCoord(lat, lng) || e.cancelledAt) continue;
    features.push({ type: "Feature", properties: { w: heatWeight(e) }, geometry: { type: "Point", coordinates: [lng, lat] } });
  }
  return { type: "FeatureCollection", features };
}

// The layer's look: TUNR blue for a few meets, through purple and orange,
// to red where they're busiest. Fades out as you zoom right in, where the
// pins say it better.
export const HEAT_PAINT = {
  "heatmap-weight": ["interpolate", ["linear"], ["get", "w"], 0, 0, HEAT_MAX_WEIGHT, 1],
  "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 6, 0.8, 12, 2],
  "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 6, 18, 12, 40],
  "heatmap-opacity": ["interpolate", ["linear"], ["zoom"], 11, 0.75, 14, 0],
  "heatmap-color": [
    "interpolate",
    ["linear"],
    ["heatmap-density"],
    0, "rgba(0,128,240,0)",
    0.2, "rgba(0,128,240,0.55)",
    0.45, "rgba(168,85,247,0.7)",
    0.7, "rgba(249,115,22,0.85)",
    1, "rgba(239,68,68,0.95)",
  ],
};
