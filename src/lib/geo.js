// Distance between the viewer and a meet.
//
// Pure functions, no browser APIs, so they can be unit tested in plain Node.
// Getting the viewer's coordinates lives in the app (navigator.geolocation).

const EARTH_RADIUS_MILES = 3958.8;

const toRadians = (deg) => (deg * Math.PI) / 180;

// Great-circle distance in miles. Straight-line, not driving distance —
// enough for "how far is this roughly" and for ordering meets by proximity.
export function haversineMiles(lat1, lng1, lat2, lng2) {
  if (![lat1, lng1, lat2, lng2].every((n) => typeof n === "number" && Number.isFinite(n))) {
    return null;
  }
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_MILES * Math.asin(Math.min(1, Math.sqrt(a)));
}

// Short label for a card: sub-mile reads as "0.4 mi", double digits drop the
// decimal so the line stays tidy.
export function formatMiles(miles) {
  if (miles === null || miles === undefined || !Number.isFinite(miles)) return null;
  if (miles < 0.1) return "< 0.1 mi";
  if (miles < 10) return `${miles.toFixed(1)} mi`;
  return `${Math.round(miles)} mi`;
}

// Adds distanceMi (number) and distanceLabel (string) to each event, given the
// viewer's position. Returns events untouched when position is unknown.
export function withDistances(events, position) {
  if (!position || typeof position.lat !== "number" || typeof position.lng !== "number") {
    return events;
  }
  return events.map((event) => {
    const miles = haversineMiles(position.lat, position.lng, event.lat, event.lng);
    return miles === null
      ? event
      : { ...event, distanceMi: miles, distanceLabel: formatMiles(miles) };
  });
}

// Where the Directions button sends people. A street address beats the map
// pin: Google geocodes "1828 Jonesboro Rd, McDonough, GA" to the door, while
// a pin entered from a flyer can be a few hundred metres off. Venue names
// without a street number ("Historic District") fall back to the pin, and a
// meet with neither ("spot announced a week before") gets no button.
export function directionsUrl(event) {
  if (!event) return null;
  const base = "https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=";
  const location = (event.location || "").trim();
  if (/\d/.test(location)) {
    const place = event.city ? `${location}, ${event.city}` : location;
    return base + encodeURIComponent(place);
  }
  if (typeof event.lat === "number" && typeof event.lng === "number") {
    return base + `${event.lat},${event.lng}`;
  }
  return null;
}

// The same trip in Waze. Street address first (like directionsUrl), then the
// pin; null when there's neither. Opens the Waze app if it's installed.
export function wazeUrl(place) {
  if (!place) return null;
  const location = (place.location || place.place || "").trim();
  if (/\d/.test(location)) {
    const q = place.city ? `${location}, ${place.city}` : location;
    return `https://waze.com/ul?q=${encodeURIComponent(q)}&navigate=yes`;
  }
  const lat = Number(place.lat);
  const lng = Number(place.lng);
  if (place.lat != null && place.lng != null && Number.isFinite(lat) && Number.isFinite(lng)) return `https://waze.com/ul?ll=${lat},${lng}&navigate=yes`;
  return null;
}

// The top bar's place line: your profile's city ("SAVANNAH, GA"), or
// GEORGIA when there isn't one.
export function cityLine(city) {
  const c = String(city || "").replace(/\s+/g, " ").trim();
  return c ? c.toUpperCase().slice(0, 28) : "GEORGIA";
}
