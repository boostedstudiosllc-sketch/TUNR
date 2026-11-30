import { useEffect, useState } from "react";
import Sheet, { sheetTitle, muted, label, field, bigButton, quietButton } from "./Sheet.jsx";
import LoadError from "./LoadError.jsx";
import { loadMyShop, saveMyShop, deleteMyShop, uploadShopLogo, payForListing, manageListing } from "../lib/localShops.js";
import { loadCarMakes } from "../lib/store.js";
import { geocodeLocation } from "../lib/geocode.js";
import { MAPBOX_TOKEN } from "../lib/mapboxLoader.js";
import { SHOP_CATEGORIES, formProblem, ownerStatus, statsLine, priceText } from "../lib/localShopRules.js";

const open = (link) => window.dispatchEvent(new CustomEvent("tunr:open", { detail: { link } }));
const EMPTY = { name: "", category: "", about: "", address: "", city: "", lat: null, lng: null, makes: [], logo_url: "", website: "", booking_url: "", instagram: "", phone: "", deal_title: "", deal_details: "", deal_code: "", banner_title: "", banner_body: "" };
const TONES = { good: "var(--a-86efac)", ready: "var(--a-86efac)", warn: "var(--a-fbbf24)", wait: "var(--a-fbbf24)", bad: "var(--a-f87171)" };
const BORDERS = { good: "#22C55E", ready: "#22C55E", warn: "#F59E0B", wait: "#F59E0B", bad: "#EF4444" };

// Perks → Local shops → Own a shop?: set up your shop page, send it for
// review, pay monthly once approved, see how many members it reaches (143).
export default function MyShop({ user, onClose, onNeedAccount, onToast }) {
  const [mine, setMine] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [makes, setMakes] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");

  function load() {
    setError("");
    return loadMyShop()
      .then((m) => {
        setMine(m);
        if (m?.shop) setForm(Object.fromEntries(Object.keys(EMPTY).map((k) => [k, m.shop[k] ?? EMPTY[k]])));
      })
      .catch((e) => setError(e.message));
  }
  useEffect(() => {
    if (!user) return;
    load();
    loadCarMakes()
      .then((m) => setMakes(m.filter((x) => x !== "Other")))
      .catch((e) => setError(e.message));
  }, [user?.id]);

  if (!user) {
    return (
      <Sheet onClose={onClose} label="List your shop">
        <div style={sheetTitle}>LIST YOUR SHOP ON TUNR</div>
        <div style={muted}>Sign in (or make a free account) to set up your shop's page.</div>
        <button onClick={onNeedAccount} style={bigButton}>SIGN IN</button>
      </Sheet>
    );
  }

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const toggleMake = (m) => setForm((f) => ({ ...f, makes: f.makes.includes(m) ? f.makes.filter((x) => x !== m) : [...f.makes, m].sort() }));
  const shop = mine?.shop;
  const status = ownerStatus(mine);

  async function act(key, fn) {
    setBusy(key);
    setProblem("");
    try {
      await fn();
    } catch (e) {
      setProblem(e.message);
      onToast(e.message);
    } finally {
      setBusy("");
    }
  }
  const save = () => {
    // A form mistake shows on the line above the button (no pop-up over it).
    const p = formProblem(form);
    if (p) return setProblem(p);
    return act("save", async () => {
      const r = await saveMyShop({ ...form, lat: form.lat ?? null, lng: form.lng ?? null });
      onToast(r.review === "pending" ? "Sent for review. We'll alert you." : "Saved");
      await load();
    });
  };
  const findAddress = () =>
    act("pin", async () => {
      const g = await geocodeLocation(form.address, form.city, { token: MAPBOX_TOKEN });
      if (g.status === "error") throw new Error(`Couldn't look up the address. (${g.reason})`);
      if (g.status === "none") throw new Error("That address wasn't found on the map. Check it, or tap I'M AT THE SHOP while you're there.");
      setForm((f) => ({ ...f, lat: g.lat, lng: g.lng }));
      onToast(g.status === "area" ? "Pinned to the area (not the exact spot). Save to keep it." : "Pinned. Save to keep it.");
    });
  const atShop = () =>
    act("pin", () =>
      new Promise((resolve, reject) => {
        if (!navigator.geolocation) return reject(new Error("This browser can't share your location."));
        navigator.geolocation.getCurrentPosition(
          (p) => (setForm((f) => ({ ...f, lat: p.coords.latitude, lng: p.coords.longitude })), onToast("Pinned where you are. Save to keep it."), resolve()),
          (err) => reject(new Error(err.code === 1 ? "Location is blocked for TUNR. Settings → Location shows how to turn it on." : `Couldn't find your location. (${err.message || "no reason given"})`)),
          { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
        );
      })
    );
  const onLogo = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file)
      act("logo", async () => {
        const url = await uploadShopLogo(file, shop.id);
        setForm((f) => ({ ...f, logo_url: url }));
      });
  };
  const remove = () => {
    if (!window.confirm("Remove your shop page? This can't be undone.")) return;
    act("delete", async () => {
      await deleteMyShop();
      onToast("Your shop page is removed");
      setForm(EMPTY);
      await load();
    });
  };

  return (
    <Sheet onClose={onClose} label="My shop" zIndex={300}>
      <div style={sheetTitle}>{shop ? "MY SHOP" : "LIST YOUR SHOP ON TUNR"}</div>
      <LoadError message={error} onRetry={load} />
      {!mine && !error && <div style={muted}>Loading…</div>}
      {mine && (
        <>
          {!shop && (
            <div style={{ ...muted, marginBottom: 10 }}>
              A verified page in Perks where members find you by their car, a deal for TUNR members, and a turn in the Discover banner. <b style={{ color: "var(--n-f0f0f0)" }}>{priceText(mine.price_cents)}</b>, cancel anytime. Fill it in and send it for review; you only pay once it's approved.
              {!mine.open && <div style={{ color: "var(--a-fbbf24)", marginTop: 6 }}>TUNR isn't taking new shops right now. Check back soon, or email boostedstudiosllc@gmail.com to get on the list.</div>}
            </div>
          )}
          {status && <div style={{ ...statusBox, borderColor: BORDERS[status.tone], color: TONES[status.tone] }}>{status.text}</div>}
          {shop && mine.live && <div style={{ ...muted, fontSize: 12.5, marginBottom: 8 }}>{statsLine(mine.stats)}</div>}

          {shop?.status === "approved" && (
            <div style={{ display: "flex", gap: 8, marginBottom: 6 }}>
              {!mine.paying && (
                <button disabled={busy === "pay"} onClick={() => act("pay", payForListing)} style={{ ...bigButton, marginTop: 0 }}>
                  {busy === "pay" ? "OPENING…" : `START LISTING · ${priceText(mine.price_cents)}`}
                </button>
              )}
              {mine.can_manage && (
                <button disabled={busy === "manage"} onClick={() => act("manage", manageListing)} style={{ ...quietButton, marginTop: 0 }}>
                  {busy === "manage" ? "OPENING…" : "BILLING"}
                </button>
              )}
            </div>
          )}
          {shop && (
            <button onClick={() => open(`biz:${shop.id}`)} style={{ ...quietButton, marginTop: 0, marginBottom: 10 }}>
              👀 {mine.live ? "SEE MY PAGE" : "PREVIEW MY PAGE"}
            </button>
          )}

          {(shop || mine.open) && (
            <>
              <div style={label}>SHOP NAME</div>
              <input style={field} maxLength={60} value={form.name} onChange={set("name")} placeholder="Peach State Tint" />
              <div style={{ ...label, marginTop: 10 }}>WHAT YOU DO</div>
              <select style={field} value={form.category} onChange={set("category")}>
                <option value="">Pick one…</option>
                {SHOP_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.icon} {c.label}
                  </option>
                ))}
              </select>
              <div style={{ ...label, marginTop: 10 }}>STREET ADDRESS</div>
              <input style={field} maxLength={200} value={form.address} onChange={set("address")} placeholder="123 Main St" />
              <div style={{ ...label, marginTop: 10 }}>CITY</div>
              <input style={field} maxLength={60} value={form.city} onChange={set("city")} placeholder="Marietta, GA" />
              <div style={{ ...label, marginTop: 10 }}>MAP PIN (SO MEMBERS NEARBY FIND YOU)</div>
              <div style={{ ...muted, fontSize: 12.5 }}>{form.lat != null ? `📍 Set (${Number(form.lat).toFixed(4)}, ${Number(form.lng).toFixed(4)})` : "Not set yet. TUNR can set it when we review your page."}</div>
              <div style={{ display: "flex", gap: 8 }}>
                {MAPBOX_TOKEN && (
                  <button disabled={busy === "pin"} onClick={findAddress} style={{ ...quietButton, marginTop: 6 }}>
                    FIND MY ADDRESS
                  </button>
                )}
                <button disabled={busy === "pin"} onClick={atShop} style={{ ...quietButton, marginTop: 6 }}>
                  I'M AT THE SHOP
                </button>
              </div>

              <div style={{ ...label, marginTop: 14 }}>CAR BRANDS YOU WORK ON</div>
              <div style={{ ...muted, fontSize: 12.5, marginBottom: 6 }}>Members see you under "shops for my car". Pick none if you work on everything.</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, maxHeight: 180, overflowY: "auto" }}>
                <button aria-pressed={form.makes.length === 0} onClick={() => setForm((f) => ({ ...f, makes: [] }))} style={chip(form.makes.length === 0)}>
                  Every make
                </button>
                {makes.map((m) => (
                  <button key={m} aria-pressed={form.makes.includes(m)} onClick={() => toggleMake(m)} style={chip(form.makes.includes(m))}>
                    {m}
                  </button>
                ))}
              </div>

              <div style={{ ...label, marginTop: 14 }}>DEAL FOR TUNR MEMBERS</div>
              <input style={field} maxLength={60} value={form.deal_title} onChange={set("deal_title")} placeholder="15% off any tint" />
              <textarea style={{ ...field, minHeight: 60, marginTop: 6 }} maxLength={300} value={form.deal_details} onChange={set("deal_details")} placeholder="The fine print (optional): what it covers, how to claim it." />
              <input style={{ ...field, marginTop: 6 }} maxLength={30} value={form.deal_code} onChange={set("deal_code")} placeholder="Code (optional), e.g. TUNR15" />
              <div style={{ ...muted, fontSize: 12 }}>Without a code, members show this screen at your shop.</div>

              <div style={{ ...label, marginTop: 14 }}>ABOUT</div>
              <textarea style={{ ...field, minHeight: 80 }} maxLength={600} value={form.about} onChange={set("about")} placeholder="What you do best, hours, how to book." />
              <div style={{ ...label, marginTop: 10 }}>LOGO</div>
              {!shop && <div style={{ ...muted, fontSize: 12.5 }}>Add your logo after you send the page for review.</div>}
              {shop && <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                {form.logo_url && <img src={form.logo_url} alt="" style={{ width: 52, height: 52, borderRadius: 10, objectFit: "cover" }} />}
                <label style={{ ...quietButton, marginTop: 0, width: "auto", padding: "10px 14px", cursor: "pointer" }}>
                  {busy === "logo" ? "UPLOADING…" : form.logo_url ? "CHANGE" : "UPLOAD"}
                  <input type="file" accept="image/*" onChange={onLogo} style={{ display: "none" }} />
                </label>
                {form.logo_url && <button onClick={() => setForm((f) => ({ ...f, logo_url: "" }))} style={{ ...quietButton, marginTop: 0, width: "auto", padding: "10px 14px" }}>REMOVE</button>}
              </div>}
              <div style={{ ...label, marginTop: 10 }}>CONTACT (ALL OPTIONAL)</div>
              <input style={field} maxLength={20} value={form.phone} onChange={set("phone")} placeholder="Phone" inputMode="tel" />
              <input style={{ ...field, marginTop: 6 }} maxLength={300} value={form.website} onChange={set("website")} placeholder="Website (https://…)" />
              <input style={{ ...field, marginTop: 6 }} maxLength={300} value={form.booking_url} onChange={set("booking_url")} placeholder="Booking link (https://…)" />
              <input style={{ ...field, marginTop: 6 }} maxLength={31} value={form.instagram} onChange={set("instagram")} placeholder="Instagram @handle" />
              <div style={{ ...label, marginTop: 10 }}>YOUR DISCOVER BANNER (OPTIONAL)</div>
              <input style={field} maxLength={60} value={form.banner_title} onChange={set("banner_title")} placeholder={form.name || "Title (your shop name if blank)"} />
              <input style={{ ...field, marginTop: 6 }} maxLength={140} value={form.banner_body} onChange={set("banner_body")} placeholder={form.deal_title ? `${form.deal_title} for TUNR members` : "One line (your deal if blank)"} />

              {problem && <div role="alert" style={{ color: "var(--a-ef4444)", fontSize: 13, marginTop: 10, fontFamily: "'Barlow', sans-serif" }}>{problem}</div>}
              <button disabled={busy === "save"} onClick={save} style={bigButton}>
                {busy === "save" ? "SAVING…" : !shop || shop.status === "rejected" ? "SEND FOR REVIEW" : "SAVE"}
              </button>
              <div style={{ ...muted, fontSize: 11.5, marginTop: 8 }}>
                Billed monthly by card once approved; cancel anytime in billing and your page stays up to the end of the paid month. No refunds for part months. Changing your name, address, kind of shop, links, logo or banner asks TUNR to check again. See the Terms of Service (Shop listings).
              </div>
              {shop && (
                <button disabled={busy === "delete"} onClick={remove} style={{ ...quietButton, color: "var(--a-ef4444)" }}>
                  REMOVE MY SHOP
                </button>
              )}
            </>
          )}
        </>
      )}
    </Sheet>
  );
}

const statusBox = { border: "1px solid", borderRadius: 10, padding: "10px 12px", fontSize: 13.5, marginBottom: 10, fontFamily: "'Barlow', sans-serif", fontWeight: 600 };
const chip = (on) => ({ padding: "6px 10px", borderRadius: 16, fontSize: 12, fontWeight: 700, cursor: "pointer", background: on ? "rgba(0, 128, 240,0.16)" : "var(--n-161616)", color: on ? "var(--a-3cabfd)" : "var(--n-888888)", border: `1px solid ${on ? "#0080F0" : "var(--n-2a2a2a)"}`, fontFamily: "'Barlow Condensed', sans-serif" });
