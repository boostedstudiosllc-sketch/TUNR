import { useEffect, useState } from "react";
import Sheet, { muted, bigButton, quietButton } from "./Sheet.jsx";
import LoadError from "./LoadError.jsx";
import { loadShopPage, recordShopEvent } from "../lib/localShops.js";
import { categoryOf, worksOn, instagramUrl, phoneUrl } from "../lib/localShopRules.js";
import { directionsUrl, wazeUrl } from "../lib/geo.js";
import { showToast } from "../lib/toast.js";

// A local shop's page (143): who they are, what they work on, the members'
// deal, and how to get there or get in touch.
export default function ShopPage({ id, user, onClose, onNeedAccount }) {
  const [shop, setShop] = useState(undefined);
  const [error, setError] = useState("");
  const [showCode, setShowCode] = useState(false);

  function load() {
    setError("");
    return loadShopPage(id)
      .then((s) => {
        setShop(s);
        if (s?.live && user && !s.mine) recordShopEvent(id, "view").catch(() => {}); // quiet: counting a view for the owner's stats isn't the member's problem
      })
      .catch((e) => setError(e.message));
  }
  useEffect(() => {
    load();
  }, [id, user?.id]);

  const tap = () => user && shop?.live && !shop.mine && recordShopEvent(id, "link").catch(() => {}); // quiet: a tap count for the owner's stats
  function revealDeal() {
    if (!user) return onNeedAccount();
    setShowCode(true);
    if (shop?.live && !shop.mine) recordShopEvent(id, "deal").catch(() => {}); // quiet: a count for the owner's stats
    if (shop?.deal_code) navigator.clipboard?.writeText(shop.deal_code).then(() => showToast("Code copied")).catch(() => {}); // quiet: the code is on screen; copying is a convenience
  }

  const c = categoryOf(shop?.category);
  const place = shop ? { location: shop.address, city: shop.city, lat: shop.lat, lng: shop.lng } : null;
  const links = shop
    ? [
        ["🧭 Directions", directionsUrl(place)],
        ["🚙 Waze", wazeUrl(place)],
        ["📞 Call", phoneUrl(shop.phone)],
        ["📅 Book", shop.booking_url],
        ["🌐 Website", shop.website],
        ["📸 Instagram", instagramUrl(shop.instagram)],
      ].filter(([, href]) => href)
    : [];

  return (
    <Sheet onClose={onClose} label={shop?.name || "Shop"} zIndex={320}>
      <LoadError message={error} onRetry={load} />
      {shop === undefined && !error && <div style={muted}>Loading…</div>}
      {shop === null && <div style={muted}>This shop isn't listed right now.</div>}
      {shop && (
        <div>
          {!shop.live && <div style={{ ...note, borderColor: "#A16207", color: "var(--a-fbbf24)" }}>Preview: members can't see this page until it's approved and live.</div>}
          <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
            {shop.logo_url ? <img src={shop.logo_url} alt="" style={logo} /> : <span aria-hidden="true" style={{ ...logo, display: "grid", placeItems: "center", fontSize: 34 }}>{c.icon}</span>}
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 24, fontWeight: 900, lineHeight: 1.1 }}>{shop.name}</div>
              {shop.verified && <div style={{ color: "#0080F0", fontSize: 12, fontWeight: 800, letterSpacing: 1 }}>✓ CHECKED BY TUNR</div>}
              <div style={{ ...muted, fontSize: 13 }}>{c.icon} {c.label} · {shop.city}</div>
            </div>
          </div>
          <div style={{ ...muted, marginTop: 10, color: "var(--n-cccccc)" }}>{shop.makes?.length ? `Works on ${shop.makes.join(", ")}` : worksOn(shop.makes)}</div>
          {shop.about && <div style={{ ...muted, marginTop: 8, whiteSpace: "pre-wrap", color: "var(--n-cccccc)" }}>{shop.about}</div>}

          <div style={dealBox}>
            <div style={{ fontSize: 11, letterSpacing: 1.6, fontWeight: 800, color: "#A16207" }}>🎁 TUNR MEMBER DEAL</div>
            <div style={{ fontSize: 21, fontWeight: 900, color: "var(--a-fbbf24)", marginTop: 2 }}>{shop.deal_title}</div>
            {shop.deal_details && <div style={{ ...muted, color: "var(--n-cccccc)", marginTop: 4 }}>{shop.deal_details}</div>}
            {showCode && user ? (
              shop.deal_code ? (
                <div style={{ marginTop: 10, fontSize: 26, fontWeight: 900, letterSpacing: 3, textAlign: "center", padding: "10px 0", border: "2px dashed var(--a-fbbf24)", borderRadius: 10 }}>{shop.deal_code}</div>
              ) : (
                <div style={{ ...muted, marginTop: 8, color: "var(--n-f0f0f0)" }}>Show this screen at the shop to get the deal.</div>
              )
            ) : (
              <button onClick={revealDeal} style={{ ...bigButton, marginTop: 10, background: "#FACC15", color: "#1a1a1a", border: "none" }}>
                {user ? (shop.has_code ? "SHOW MY CODE" : "GET THE DEAL") : "SIGN IN TO GET THE DEAL"}
              </button>
            )}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 12 }}>
            {links.map(([text, href]) => (
              <a key={text} href={href} target={href.startsWith("tel:") ? undefined : "_blank"} rel="noopener noreferrer" onClick={tap} style={{ ...quietButton, marginTop: 0, textAlign: "center", textDecoration: "none", display: "block" }}>
                {text}
              </a>
            ))}
          </div>
          <div style={{ ...muted, marginTop: 8, fontSize: 12 }}>📍 {shop.address}, {shop.city}</div>
          <div style={{ ...muted, fontSize: 11.5, marginTop: 12 }}>
            A paid listing. TUNR checks each shop is a real business, but the shop's work, prices and deal are between you and the shop; TUNR isn't part of it and doesn't guarantee it (Terms of Service).
          </div>
        </div>
      )}
    </Sheet>
  );
}

const logo = { width: 72, height: 72, borderRadius: 14, objectFit: "cover", background: "var(--n-1a1a1a)", flexShrink: 0 };
const dealBox = { marginTop: 14, padding: "14px 16px", borderRadius: 14, background: "linear-gradient(135deg, rgba(250,204,21,0.10), rgba(161,98,7,0.10))", border: "1px solid #A16207" };
const note = { border: "1px solid", borderRadius: 10, padding: "8px 12px", fontSize: 13, marginTop: 14, marginBottom: 12, fontFamily: "'Barlow', sans-serif" };
