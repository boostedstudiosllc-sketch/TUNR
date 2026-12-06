import { useEffect, useRef, useState } from "react";
import { loadMapbox } from "../lib/mapboxLoader.js";
import { frame } from "../lib/driveRules.js";
import { carIconSvg } from "../lib/carIcon.js";
import { showError } from "../lib/toast.js";

// A drive (or all of them) on a map: Mapbox streets when there's a key,
// else the route drawn on its own. car: { lat, lng, heading, color, body }
// for the replay or a live recording. Always dark, like the convoy map.
export default function DriveMap({ routes, car = null, height = 220, many = false }) {
  const [gl, setGl] = useState(undefined);
  useEffect(() => {
    loadMapbox()
      .then(setGl)
      .catch((e) => {
        showError("The street map didn't load, so it's the route on its own.", e);
        setGl(null);
      });
  }, []);
  const live = (routes || []).filter((r) => Array.isArray(r) && r.length > 1);
  if (gl === undefined) return <div style={{ height, borderRadius: 12, background: "#0B0D10" }} />;
  return gl ? <StreetMap gl={gl} routes={live} car={car} height={height} many={many} /> : <Drawing routes={live} car={car} height={height} many={many} />;
}

const LINE = "#3CABFD";

function StreetMap({ gl, routes, car, height, many }) {
  const box = useRef(null);
  const map = useRef(null);
  const marker = useRef(null);
  const ready = useRef(false);

  useEffect(() => {
    map.current = new gl.Map({ container: box.current, style: "mapbox://styles/mapbox/dark-v11", center: [-84.39, 33.75], zoom: 10, interactive: true, performanceMetricsCollection: false });
    map.current.on("load", () => {
      ready.current = true;
      draw();
    });
    return () => {
      marker.current?.remove();
      map.current?.remove();
      map.current = null;
      ready.current = false;
    };
  }, [gl]);

  function draw() {
    const m = map.current;
    if (!m || !ready.current) return;
    const data = { type: "FeatureCollection", features: routes.map((r) => ({ type: "Feature", geometry: { type: "LineString", coordinates: r.map(([la, ln]) => [ln, la]) } })) };
    if (m.getSource("drives")) m.getSource("drives").setData(data);
    else {
      m.addSource("drives", { type: "geojson", data });
      m.addLayer({ id: "drives", type: "line", source: "drives", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": LINE, "line-width": many ? 2.5 : 4, "line-opacity": many ? 0.45 : 0.95 } });
    }
    const pts = routes.flat();
    if (pts.length) {
      const lats = pts.map((p) => p[0]);
      const lngs = pts.map((p) => p[1]);
      m.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: 30, maxZoom: 15, duration: 0 });
    }
  }
  useEffect(draw, [routes.length, routes[0]?.length]);

  useEffect(() => {
    if (!map.current) return;
    if (!car) {
      marker.current?.remove();
      marker.current = null;
      return;
    }
    if (!marker.current) {
      const el = document.createElement("div");
      marker.current = new gl.Marker({ element: el }).setLngLat([car.lng, car.lat]).addTo(map.current);
    }
    marker.current.getElement().innerHTML = `<div style="transform:rotate(${car.heading || 0}deg);display:flex">${carIconSvg({ color: car.color, body: car.body, size: 30 })}</div>`;
    marker.current.setLngLat([car.lng, car.lat]);
  }, [car?.lat, car?.lng, car?.heading]);

  return <div ref={box} style={{ height, borderRadius: 12, overflow: "hidden" }} />;
}

function Drawing({ routes, car, height, many }) {
  const W = 360;
  const f = frame(car ? [...routes, [[car.lat, car.lng]]] : routes, W, height, 18);
  if (!f)
    return (
      <div style={{ height, borderRadius: 12, background: "#0B0D10", display: "flex", alignItems: "center", justifyContent: "center", color: "#5E6773", fontFamily: "'Barlow', sans-serif", fontSize: 13 }}>
        No route yet
      </div>
    );
  const path = (r) => r.map((p) => f.project(p).map((n) => n.toFixed(1)).join(",")).join(" ");
  const one = !many && routes.length === 1 ? routes[0] : null;
  const at = car ? f.project([car.lat, car.lng]) : null;
  return (
    <svg viewBox={`0 0 ${W} ${height}`} style={{ width: "100%", height, display: "block", borderRadius: 12, background: "radial-gradient(circle at 50% 40%, #121A24, #0B0D10)" }} role="img" aria-label={many ? "All your drives" : "The route"}>
      {routes.map((r, i) => (
        <polyline key={i} points={path(r)} fill="none" stroke={LINE} strokeWidth={many ? 2 : 3.5} strokeOpacity={many ? 0.45 : 0.95} strokeLinecap="round" strokeLinejoin="round" />
      ))}
      {one && (
        <>
          <circle cx={f.project(one[0])[0]} cy={f.project(one[0])[1]} r="5" fill="#22C55E" stroke="#0B0D10" strokeWidth="2" />
          <circle cx={f.project(one[one.length - 1])[0]} cy={f.project(one[one.length - 1])[1]} r="5" fill="#EF4444" stroke="#0B0D10" strokeWidth="2" />
        </>
      )}
      {at && <image href={`data:image/svg+xml;utf8,${encodeURIComponent(carIconSvg({ color: car.color, body: car.body, size: 28 }))}`} x={at[0] - 8.4} y={at[1] - 14} width="16.8" height="28" transform={`rotate(${car.heading || 0} ${at[0]} ${at[1]})`} />}
    </svg>
  );
}

// The little squiggle in the drives list.
export function RouteThumb({ route, size = 44 }) {
  const f = route?.length > 1 ? frame([route], size, size, 4) : null;
  if (!f) return <div style={{ width: size, height: size }} />;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <polyline points={route.map((p) => f.project(p).map((n) => n.toFixed(1)).join(",")).join(" ")} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
