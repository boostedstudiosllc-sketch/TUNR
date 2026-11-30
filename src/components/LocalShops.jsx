import { useEffect, useRef, useState } from "react";
import { loadLocalShops } from "../lib/localShops.js";
import { loadVehicles } from "../lib/store.js";
import { SHOP_CATEGORIES, categoryOf, garageMakes, milesText } from "../lib/localShopRules.js";
import LoadError from "./LoadError.jsx";

const open = (link) => window.dispatchEvent(new CustomEvent("tunr:open", { detail: { link } }));

// Perks → Local shops: paid, verified shop pages (143). For your car first
// (your garage's main make), nearest first once you share where you are.
export default function LocalShops({ user }) {
  const [makes, setMakes] = useState([]);
  const [forCar, setForCar] = useState(true);
  const [category, setCategory] = useState("");
  const [here, setHere] = useState(null);
  const [locating, setLocating] = useState(false);
  const [shops, setShops] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!user) return setMakes([]);
    loadVehicles(user.id)
      .then((v) => setMakes(garageMakes(v)))
      .catch((e) => setError(e.message));
  }, [user?.id]);

  const make = forCar ? makes[0] || null : null;
  const latest = useRef(0);
  function refresh() {
    setError("");
    const n = ++latest.current; // an older answer arriving late is dropped
    return loadLocalShops({ lat: here?.lat, lng: here?.lng, make, category })
      .then((list) => n === latest.current && setShops(list))
      .catch((e) => n === latest.current && setError(e.message));
  }
  useEffect(() => {
    refresh();
  }, [make, category, here?.lat, here?.lng]);

  function nearMe() {
    if (!navigator.geolocation) return setError("This browser can't share your location.");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => (setLocating(false), setHere({ lat: p.coords.latitude, lng: p.coords.longitude })),
      (err) => (setLocating(false), setError(err.code === 1 ? "Location is blocked for TUNR. Settings → Location shows how to turn it on." : `Couldn't find your location. (${err.message || "no reason given"})`)),
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 }
    );
  }

  return (
    <section aria-label="Local shops" style={{ marginBottom: 16 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
        <div style={{ fontSize: 19, fontWeight: 900, letterSpacing: 0.6 }}>🏪 LOCAL SHOPS</div>
        <button onClick={() => open("open:my-shop")} style={linkButton}>
          Own a shop?
        </button>
      </div>
      <div style={{ fontSize: 12.5, color: "var(--n-888888)", fontFamily: "'Barlow', sans-serif", marginBottom: 8 }}>
        Detailers, tint, wraps and tuners checked by TUNR, each with a deal for members.
      </div>
      <div style={{ display: "flex", gap: 6, marginBottom: 8, flexWrap: "wrap" }}>
        {makes[0] && (
          <button aria-pressed={forCar} onClick={() => setForCar((v) => !v)} style={pill(forCar)}>
            🚗 For my {makes[0]}
          </button>
        )}
        <button aria-pressed={Boolean(here)} disabled={locating} onClick={() => (here ? setHere(null) : nearMe())} style={pill(Boolean(here))}>
          {locating ? "Finding you…" : here ? "📍 Nearest first" : "📍 Near me"}
        </button>
      </div>
      <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 6, marginBottom: 6 }}>
        <button aria-pressed={!category} onClick={() => setCategory("")} style={pill(!category)}>
          All
        </button>
        {SHOP_CATEGORIES.map((c) => (
          <button key={c.id} aria-pressed={category === c.id} onClick={() => setCategory(category === c.id ? "" : c.id)} style={pill(category === c.id)}>
            {c.icon} {c.label}
          </button>
        ))}
      </div>
      <LoadError message={error} onRetry={refresh} />
      {shops === null && !error && <div style={emptyText}>Loading shops…</div>}
      {shops?.length === 0 && (
        <div style={emptyText}>
          {make ? `No shops for ${make} yet${category ? " in that category" : ""}.` : category ? "No shops of this kind yet." : "No shops listed yet."}{" "}
          {make || category ? (
            <button onClick={() => (setForCar(false), setCategory(""))} style={linkButton}>
              See every shop
            </button>
          ) : (
            <button onClick={() => open("open:my-shop")} style={linkButton}>
              Run a shop? List it
            </button>
          )}
        </div>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {(shops || []).map((s) => (
          <ShopRow key={s.id} shop={s} />
        ))}
      </div>
    </section>
  );
}

export function ShopRow({ shop: s }) {
  const c = categoryOf(s.category);
  return (
    <button onClick={() => open(`biz:${s.id}`)} style={row}>
      {s.logo_url ? <img src={s.logo_url} alt="" style={logo} /> : <span aria-hidden="true" style={{ ...logo, display: "grid", placeItems: "center", fontSize: 24 }}>{c.icon}</span>}
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "flex", gap: 5, fontSize: 16, fontWeight: 900, minWidth: 0 }}>
          <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{s.name}</span>
          {s.verified && <span title="Checked by TUNR" style={{ color: "#0080F0", flexShrink: 0 }}>✓</span>}
        </span>
        <span style={{ display: "block", fontSize: 12, color: "var(--n-888888)", fontFamily: "'Barlow', sans-serif" }}>
          {[c.label, s.city, milesText(s.miles)].filter(Boolean).join(" · ")}
        </span>
        <span style={{ display: "block", fontSize: 13, color: "var(--a-fbbf24)", fontWeight: 800, marginTop: 2 }}>🎁 {s.deal_title}</span>
      </span>
      <span aria-hidden="true" style={{ fontSize: 20, color: "var(--n-666666)" }}>›</span>
    </button>
  );
}

const pill = (on) => ({
  flexShrink: 0,
  padding: "7px 12px",
  borderRadius: 18,
  fontSize: 12,
  fontWeight: 800,
  letterSpacing: 0.4,
  whiteSpace: "nowrap",
  cursor: "pointer",
  background: on ? "rgba(0, 128, 240,0.16)" : "var(--n-161616)",
  color: on ? "var(--a-3cabfd)" : "var(--n-888888)",
  border: `1px solid ${on ? "#0080F0" : "var(--n-2a2a2a)"}`,
  fontFamily: "'Barlow Condensed', sans-serif",
});
const row = { display: "flex", alignItems: "center", gap: 12, width: "100%", padding: "12px 14px", background: "var(--n-141414)", border: "1px solid var(--n-2a2a2a)", borderRadius: 12, color: "var(--n-f0f0f0)", textAlign: "left", cursor: "pointer", fontFamily: "'Barlow Condensed', sans-serif" };
const logo = { width: 48, height: 48, borderRadius: 10, objectFit: "cover", background: "var(--n-1a1a1a)", flexShrink: 0 };
const linkButton = { background: "none", border: "none", color: "var(--a-3cabfd)", fontWeight: 800, fontSize: 13, cursor: "pointer", padding: 0, fontFamily: "'Barlow Condensed', sans-serif" };
const emptyText = { fontSize: 13, color: "var(--n-888888)", fontFamily: "'Barlow', sans-serif", padding: "6px 0" };
