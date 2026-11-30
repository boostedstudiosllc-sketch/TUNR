import { useEffect, useState } from "react";
import { muted, label, field, bigButton, quietButton } from "./Sheet.jsx";
import LoadError from "./LoadError.jsx";
import { loadShopsAdmin, reviewShop, compShop, setShopPlan } from "../lib/localShops.js";
import { geocodeLocation } from "../lib/geocode.js";
import { MAPBOX_TOKEN } from "../lib/mapboxLoader.js";
import { categoryOf, worksOn, priceText, statsLine } from "../lib/localShopRules.js";

const open = (link) => window.dispatchEvent(new CustomEvent("tunr:open", { detail: { link } }));

// Settings → Admin → Local shops: check each shop is a real business, set
// its pin, approve or send it back, pause, give free time, set the price.
export default function LocalShopsAdmin({ onToast }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [notes, setNotes] = useState({});
  const [pins, setPins] = useState({});
  const [price, setPrice] = useState("");

  function refresh() {
    setError("");
    return loadShopsAdmin()
      .then((d) => {
        setData(d);
        setPrice(String((d?.plan?.price_cents || 0) / 100));
      })
      .catch((e) => setError(e.message));
  }
  useEffect(() => {
    refresh();
  }, []);

  async function act(key, fn, done) {
    setBusy(key);
    try {
      await fn();
      onToast(done);
      await refresh();
    } catch (e) {
      onToast(e.message);
    } finally {
      setBusy("");
    }
  }
  const pinOf = (s) => {
    const t = String(pins[s.id] || "").split(",").map((x) => Number(x.trim()));
    return t.length === 2 && t.every(Number.isFinite) ? { lat: t[0], lng: t[1] } : null;
  };
  const lookUp = (s) =>
    act(
      s.id,
      async () => {
        const g = await geocodeLocation(s.address, s.city, { token: MAPBOX_TOKEN });
        if (g.status === "error") throw new Error(`Couldn't look up the address. (${g.reason})`);
        if (g.status === "none") throw new Error("That address wasn't found on the map. Type the coordinates instead.");
        setPins((p) => ({ ...p, [s.id]: `${g.lat.toFixed(6)}, ${g.lng.toFixed(6)}` }));
      },
      "Address found: check the pin, then approve"
    );

  const plan = data?.plan;
  return (
    <div>
      <div style={muted}>
        Shops pay monthly for a verified page in Perks, a member deal and a turn in the Discover banner. Before approving, check it's a real business (Google Maps, their Instagram or website) and the pin is on the shop. They only pay after you approve.
      </div>
      <LoadError message={error} onRetry={refresh} />
      {!data && !error && <div style={{ ...muted, marginTop: 10 }}>Loading…</div>}
      {data && (
        <>
          <div style={{ ...card, marginTop: 12 }}>
            <div style={{ fontFamily: "'Barlow', sans-serif", fontSize: 14 }}>
              <b>{data.paying}</b> paying · about <b>${Math.round((data.monthly_cents || 0) / 100)}</b>/month
            </div>
            <div style={{ ...label, marginTop: 8 }}>PRICE PER MONTH ($)</div>
            <input style={field} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^0-9.]/g, ""))} />
            <div style={{ ...muted, fontSize: 12 }}>New listings pay the new price; shops already paying keep theirs until they restart.</div>
            <div style={{ display: "flex", gap: 8 }}>
              <button disabled={busy === "plan"} onClick={() => act("plan", () => setShopPlan(Math.round(Number(price) * 100), plan?.open), "Price saved")} style={bigButton}>
                SAVE PRICE
              </button>
              <button disabled={busy === "plan"} onClick={() => act("plan", () => setShopPlan(plan.price_cents, !plan.open), plan?.open ? "New shops paused" : "Taking new shops")} style={quietButton}>
                {plan?.open ? "STOP NEW SHOPS" : "TAKE NEW SHOPS"}
              </button>
            </div>
          </div>
          {data.shops.length === 0 && <div style={{ ...muted, marginTop: 10 }}>No shops yet. Owners start from Perks → Local shops → Own a shop?</div>}
          {data.shops.map((s) => {
            const c = categoryOf(s.category);
            const waiting = s.status === "pending" || s.recheck;
            return (
              <div key={s.id} style={{ ...card, marginTop: 10, borderColor: waiting ? "#F59E0B" : "var(--n-222222)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <strong style={{ fontSize: 16 }}>{s.name}</strong>
                  <span style={{ ...muted, fontSize: 12, whiteSpace: "nowrap" }}>{s.live ? "🟢 LIVE" : s.status.toUpperCase()}{s.recheck ? " · RE-CHECK" : ""}</span>
                </div>
                <div style={{ ...muted, fontSize: 13 }}>
                  {c.icon} {c.label} · by {s.owner ? `@${s.owner}` : "a deleted account"} · {s.address}, {s.city}
                </div>
                <div style={{ ...muted, fontSize: 13 }}>{worksOn(s.makes)} · 🎁 {s.deal_title}{s.deal_code ? ` (code ${s.deal_code})` : ""}</div>
                <div style={{ ...muted, fontSize: 12 }}>
                  {[s.website, s.instagram && `@${s.instagram}`, s.phone].filter(Boolean).join(" · ") || "No links"}
                  {" · "}
                  {s.billing_status ? `Billing: ${s.billing_status}${s.paid_until ? ` to ${new Date(s.paid_until).toLocaleDateString()}` : ""}` : "Not paying"}
                  {s.comp_until && new Date(s.comp_until) > new Date() ? ` · free to ${new Date(s.comp_until).toLocaleDateString()}` : ""}
                </div>
                {s.live && <div style={{ ...muted, fontSize: 12 }}>{statsLine(s.stats, { admin: true })}</div>}
                <div style={{ ...muted, fontSize: 12 }}>
                  Pin: {s.lat != null ? <a href={`https://www.google.com/maps?q=${s.lat},${s.lng}`} target="_blank" rel="noopener noreferrer" style={{ color: "var(--a-3cabfd)" }}>{`${s.lat.toFixed(5)}, ${s.lng.toFixed(5)}`} (check it)</a> : "none yet"}
                  {" · "}
                  <a href={`https://www.google.com/maps/search/${encodeURIComponent(`${s.name} ${s.address} ${s.city}`)}`} target="_blank" rel="noopener noreferrer" style={{ color: "var(--a-3cabfd)" }}>
                    Search Google Maps
                  </a>
                </div>
                <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                  <input style={{ ...field, flex: 1 }} value={pins[s.id] || ""} onChange={(e) => setPins((p) => ({ ...p, [s.id]: e.target.value }))} placeholder="New pin: lat, lng (optional)" />
                  {MAPBOX_TOKEN && (
                    <button disabled={busy === s.id} onClick={() => lookUp(s)} style={{ ...small, marginTop: 0 }}>
                      FIND
                    </button>
                  )}
                </div>
                <input style={{ ...field, marginTop: 6 }} maxLength={300} value={notes[s.id] || ""} onChange={(e) => setNotes((n) => ({ ...n, [s.id]: e.target.value }))} placeholder="Note to the owner (needed to send it back)" />
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
                  <button disabled={busy === s.id} onClick={() => open(`biz:${s.id}`)} style={small}>VIEW</button>
                  {(s.status !== "approved" || s.recheck) && s.status !== "paused" && (
                    <button disabled={busy === s.id} onClick={() => act(s.id, () => reviewShop(s.id, "approve", notes[s.id], pinOf(s)), "Approved")} style={{ ...small, color: "var(--a-86efac)" }}>
                      ✓ APPROVE
                    </button>
                  )}
                  {s.status !== "rejected" && s.status !== "paused" && (
                    <button disabled={busy === s.id} onClick={() => act(s.id, () => reviewShop(s.id, "reject", notes[s.id]), "Sent back")} style={small}>
                      SEND BACK
                    </button>
                  )}
                  {s.status === "paused" ? (
                    <button disabled={busy === s.id} onClick={() => act(s.id, () => reviewShop(s.id, "unpause", notes[s.id]), "Unpaused")} style={small}>UNPAUSE</button>
                  ) : (
                    <button disabled={busy === s.id} onClick={() => act(s.id, () => reviewShop(s.id, "pause", notes[s.id]), "Paused")} style={{ ...small, color: "var(--a-f87171)" }}>PAUSE</button>
                  )}
                  <button disabled={busy === s.id} onClick={() => act(s.id, () => compShop(s.id, 30), "30 free days")} style={small}>+30 FREE DAYS</button>
                  {s.comp_until && <button disabled={busy === s.id} onClick={() => act(s.id, () => compShop(s.id, 0), "Free time ended")} style={small}>END FREE</button>}
                </div>
              </div>
            );
          })}
          <div style={{ ...muted, fontSize: 12, marginTop: 10 }}>Price now: {priceText(plan?.price_cents)}. Refunds and cancellations of card payments are done in Stripe.</div>
        </>
      )}
    </div>
  );
}

const card = { background: "var(--n-141414)", border: "1px solid var(--n-222222)", borderRadius: 12, padding: "12px 14px" };
const small = { ...quietButton, width: "auto", marginTop: 0, padding: "6px 10px", fontSize: 12 };
