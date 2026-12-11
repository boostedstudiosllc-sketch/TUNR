import { activeTheme } from "../lib/theme.js";
import { useEffect, useRef, useState } from "react";
import { HEAT_PAINT } from "../lib/heatmap.js";
import { VIBES } from "../data/events.js";

const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN;

export default function MapView({ events, onSelect, spots = [], onSelectSpot, linkups = [], onSelectLinkup, heat = null }) {
  const containerRef = useRef(null);
  const [ready, setReady] = useState(false); // the map style has loaded (layers can be added)
  const mapRef = useRef(null);
  const markersRef = useRef([]);

  // Load mapbox-gl from CDN once
  useEffect(() => {
    if (!MAPBOX_TOKEN) return;
    let cancelled = false;

    function init() {
      if (cancelled || mapRef.current || !containerRef.current) return;
      const mapboxgl = window.mapboxgl;
      mapboxgl.accessToken = MAPBOX_TOKEN;
      const map = new mapboxgl.Map({
        container: containerRef.current,
        style: `mapbox://styles/mapbox/${activeTheme() === "light" ? "light" : "dark"}-v11`,
        center: [-84.39, 33.85],
        zoom: 8.6,
        // Mapbox counts map loads (needed for its billing); its extra speed reports stay off.
        performanceMetricsCollection: false,
      });
      mapRef.current = map;
      map.on("load", () => !cancelled && setReady(true));
    }

    if (window.mapboxgl) {
      init();
    } else {
      const script = document.createElement("script");
      script.src = "https://api.mapbox.com/mapbox-gl-js/v3.3.0/mapbox-gl.js";
      script.onload = () => {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = "https://api.mapbox.com/mapbox-gl-js/v3.3.0/mapbox-gl.css";
        document.head.appendChild(link);
        init();
      };
      document.head.appendChild(script);
    }

    return () => {
      cancelled = true;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  // 🔥 Hot spots (170): a heatmap under the pins, when it's switched on.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const src = map.getSource("tunr-heat");
    if (!heat) {
      if (map.getLayer("tunr-heat")) map.removeLayer("tunr-heat");
      if (src) map.removeSource("tunr-heat");
      return;
    }
    if (src) src.setData(heat);
    else {
      map.addSource("tunr-heat", { type: "geojson", data: heat });
      map.addLayer({ id: "tunr-heat", type: "heatmap", source: "tunr-heat", paint: HEAT_PAINT });
    }
  }, [heat, ready]);

  // Sync markers whenever the event list changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !window.mapboxgl) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    events
      .filter((e) => e.lat != null && e.lng != null)
      .forEach((event) => {
        const color = VIBES[event.vibe] || "#0080F0";
        const el = document.createElement("div");
        el.style.cssText = `
          width: 30px; height: 30px;
          border-radius: 50% 50% 50% 0;
          transform: rotate(-45deg);
          background: ${color};
          border: 2px solid var(--n-0a0a0a);
          cursor: pointer;
          box-shadow: 0 4px 16px ${color}77;
          display: flex; align-items: center; justify-content: center;
        `;
        const inner = document.createElement("div");
        inner.style.cssText =
          "transform: rotate(45deg); color: var(--n-ffffff); font-size: 10px; font-weight: 900; font-family: 'Barlow Condensed', sans-serif;";
        inner.textContent = event.vibe.slice(0, 1);
        el.appendChild(inner);
        el.addEventListener("click", () => onSelect(event));

        const marker = new window.mapboxgl.Marker(el)
          .setLngLat([event.lng, event.lat])
          .addTo(map);
        markersRef.current.push(marker);
      });

    // Photo spots from the forums: a camera, smaller than a meet pin.
    spots.forEach((spot) => {
      const el = document.createElement("div");
      el.title = spot.title;
      el.style.cssText = `
        width: 26px; height: 26px; border-radius: 50%;
        background: var(--n-0e1622); border: 2px solid #38BDF8;
        display: flex; align-items: center; justify-content: center;
        font-size: 13px; cursor: pointer; box-shadow: 0 2px 10px #38BDF855;
      `;
      el.textContent = "📸";
      el.addEventListener("click", () => onSelectSpot && onSelectSpot(spot));
      markersRef.current.push(new window.mapboxgl.Marker(el).setLngLat([spot.lng, spot.lat]).addTo(map));
    });

    // Public linkups on now or soon: a yellow bolt (pulsing when live).
    linkups.forEach((l) => {
      const live = Date.parse(l.startsAt) <= Date.now();
      const el = document.createElement("div");
      el.title = `${l.kind} linkup${l.area ? ` · ${l.area}` : ""}`;
      el.setAttribute("aria-label", el.title);
      el.style.cssText = `
        width: 30px; height: 30px; border-radius: 50%;
        background: #FACC15; border: 2px solid var(--n-0a0a0a); color: var(--n-111111);
        display: flex; align-items: center; justify-content: center;
        font-size: 15px; cursor: pointer;
        box-shadow: 0 0 0 ${live ? 6 : 3}px rgba(250,204,21,${live ? 0.35 : 0.2});
      `;
      el.textContent = "⚡";
      el.addEventListener("click", () => onSelectLinkup && onSelectLinkup(l));
      markersRef.current.push(new window.mapboxgl.Marker(el).setLngLat([l.lng, l.lat]).addTo(map));
    });
  }, [events, onSelect, spots, onSelectSpot, linkups, onSelectLinkup]);

  if (!MAPBOX_TOKEN) {
    return (
      <div
        style={{
          height: 300,
          borderRadius: 12,
          border: "1px dashed var(--n-2a2a2a)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "var(--n-555555)",
          fontSize: 13,
          textAlign: "center",
          padding: 20,
        }}
      >
        Map unavailable — set VITE_MAPBOX_TOKEN to enable the live map.
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      style={{
        width: "100%",
        height: 400,
        borderRadius: 12,
        overflow: "hidden",
        border: "1px solid var(--n-222222)",
      }}
    />
  );
}
