import { useEffect, useState } from "react";
import { muted, label, field, bigButton, quietButton } from "./Sheet.jsx";
import LoadError from "./LoadError.jsx";
import { loadBuildLog, saveBuildEntry, deleteBuildEntry } from "../lib/buildLog.js";
import { loadLocalShops } from "../lib/localShops.js";
import { uploadVehiclePhoto } from "../lib/store.js";
import { LOG_CATS, logCat, costText, milesText, dayText, byYear, entryProblem } from "../lib/buildLogRules.js";

const open = (link) => window.dispatchEvent(new CustomEvent("tunr:open", { detail: { link } }));
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const blank = () => ({ id: null, done_on: today(), title: "", category: "engine", notes: "", shop_id: "", shop_name: "", mileage: "", cost: "", show_cost: false, photo_url: "", add_to_mods: true });

// A car's build log (148): a timeline of what was done, when and where.
// The owner adds and edits; everyone who can see the build page reads it.
// dark: drawn on the build page's dark card.
export default function BuildLog({ vehicleId, userId, onToast, dark = false }) {
  const [log, setLog] = useState(undefined);
  const [error, setError] = useState("");
  const [form, setForm] = useState(null);
  const [shops, setShops] = useState([]);
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");

  function load() {
    setError("");
    return loadBuildLog(vehicleId)
      .then(setLog)
      .catch((e) => setError(e.message));
  }
  useEffect(() => {
    load();
  }, [vehicleId, userId]);
  useEffect(() => {
    if (form && !shops.length)
      loadLocalShops()
        .then(setShops)
        .catch((e) => setProblem(e.message));
  }, [Boolean(form)]);

  if (error) return <LoadError message={error} onRetry={load} />;
  if (log === undefined) return null;
  if (log === null) return null; // a private page: nothing to show
  const mine = log.mine;
  if (!mine && !log.entries.length) return null;

  const text = dark ? "var(--n-e5e7eb)" : "var(--n-f0f0f0)";
  const sub = dark ? "var(--n-8a94a3)" : "var(--n-888888)";
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  async function save() {
    const p = entryProblem(form, today());
    if (p) return setProblem(p);
    setBusy("save");
    setProblem("");
    try {
      await saveBuildEntry(vehicleId, form);
      onToast?.(form.id ? "Entry updated" : "Added to your build log");
      setForm(null);
      await load();
    } catch (e) {
      setProblem(e.message);
    } finally {
      setBusy("");
    }
  }
  async function remove(entry) {
    if (!window.confirm(`Delete "${entry.title}" from the build log?`)) return;
    setBusy(entry.id);
    try {
      await deleteBuildEntry(entry.id);
      onToast?.("Deleted");
      await load();
    } catch (e) {
      onToast?.(e.message);
    } finally {
      setBusy("");
    }
  }
  async function onPhoto(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy("photo");
    try {
      const url = await uploadVehiclePhoto(file, userId);
      setForm((f) => ({ ...f, photo_url: url }));
    } catch (err) {
      setProblem(err.message);
    } finally {
      setBusy("");
    }
  }
  const edit = (x) => setForm({ ...blank(), ...x, shop_id: x.shop_id || "", shop_name: x.shop_id ? "" : x.shop_name || "", mileage: x.mileage ?? "", cost: x.cost_cents == null ? "" : String(x.cost_cents / 100), photo_url: x.photo_url || "", add_to_mods: false });

  return (
    <div style={{ marginTop: 14, color: text }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
        <div style={{ fontSize: 11, fontWeight: 900, letterSpacing: 1.8, color: sub }}>📒 BUILD LOG · {log.count}</div>
        {log.spent_cents > 0 && <div style={{ fontSize: 12, color: sub, fontFamily: "'Barlow', sans-serif" }}>{mine ? "Spent" : "Shown"}: {costText(log.spent_cents)}</div>}
      </div>
      {mine && !form && (
        <button onClick={() => (setProblem(""), setForm(blank()))} style={{ ...quietButton, marginTop: 6 }}>
          + ADD TO THE BUILD LOG
        </button>
      )}
      {mine && !log.entries.length && !form && <div style={{ ...muted, color: sub }}>Log every mod and service: what, when, where and what it cost (costs stay private unless you show them).</div>}

      {form && (
        <div style={{ marginTop: 8, padding: 12, borderRadius: 12, border: "1px solid var(--n-2a2a2a)", background: "var(--n-121212)" }}>
          <div style={label}>WHAT WAS DONE</div>
          <input style={field} maxLength={80} value={form.title} onChange={set("title")} placeholder="Coilovers, ceramic tint, oil change…" />
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <div style={{ flex: 1 }}>
              <div style={label}>DATE</div>
              <input type="date" style={field} max={today()} value={form.done_on} onChange={set("done_on")} />
            </div>
            <div style={{ flex: 1 }}>
              <div style={label}>CATEGORY</div>
              <select style={field} value={form.category} onChange={set("category")}>
                {LOG_CATS.map(([id, icon, name]) => (
                  <option key={id} value={id}>
                    {icon} {name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div style={{ ...label, marginTop: 8 }}>WHERE (OPTIONAL)</div>
          <select style={field} value={form.shop_id} onChange={set("shop_id")}>
            <option value="">{form.shop_name ? "Typed below" : "Not a TUNR shop / did it myself"}</option>
            {shops.map((s) => (
              <option key={s.id} value={s.id}>
                🏪 {s.name} · {s.city}
              </option>
            ))}
          </select>
          {!form.shop_id && <input style={{ ...field, marginTop: 6 }} maxLength={60} value={form.shop_name} onChange={set("shop_name")} placeholder="Shop name, or 'My garage'" />}
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <div style={{ flex: 1 }}>
              <div style={label}>MILEAGE</div>
              <input style={field} inputMode="numeric" value={form.mileage} onChange={(e) => setForm((f) => ({ ...f, mileage: e.target.value.replace(/\D/g, "") }))} placeholder="41000" />
            </div>
            <div style={{ flex: 1 }}>
              <div style={label}>COST ($)</div>
              <input style={field} inputMode="decimal" value={form.cost} onChange={set("cost")} placeholder="650" />
            </div>
          </div>
          <label style={{ ...muted, display: "flex", gap: 8, alignItems: "center", marginTop: 6 }}>
            <input type="checkbox" checked={form.show_cost} onChange={set("show_cost")} /> Show the cost on my build page
          </label>
          <div style={{ ...label, marginTop: 8 }}>NOTES (OPTIONAL)</div>
          <textarea style={{ ...field, minHeight: 60 }} maxLength={500} value={form.notes} onChange={set("notes")} placeholder="Brand, part number, how it feels…" />
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8 }}>
            {form.photo_url && <img src={form.photo_url} alt="" style={{ width: 52, height: 52, borderRadius: 8, objectFit: "cover" }} />}
            <label style={{ ...quietButton, marginTop: 0, width: "auto", padding: "9px 12px", cursor: "pointer" }}>
              {busy === "photo" ? "UPLOADING…" : form.photo_url ? "CHANGE PHOTO" : "+ PHOTO"}
              <input type="file" accept="image/*" onChange={onPhoto} style={{ display: "none" }} />
            </label>
            {form.photo_url && (
              <button onClick={() => setForm((f) => ({ ...f, photo_url: "" }))} style={{ ...quietButton, marginTop: 0, width: "auto", padding: "9px 12px" }}>
                REMOVE
              </button>
            )}
          </div>
          {!form.id && form.category !== "maintenance" && (
            <label style={{ ...muted, display: "flex", gap: 8, alignItems: "center", marginTop: 8 }}>
              <input type="checkbox" checked={form.add_to_mods} onChange={set("add_to_mods")} /> Also add it to my build sheet's mod list
            </label>
          )}
          {problem && <div role="alert" style={{ color: "var(--a-f87171)", fontSize: 13, marginTop: 8, fontFamily: "'Barlow', sans-serif" }}>{problem}</div>}
          <div style={{ display: "flex", gap: 8 }}>
            <button disabled={busy === "save"} onClick={save} style={bigButton}>
              {busy === "save" ? "SAVING…" : "SAVE"}
            </button>
            <button onClick={() => setForm(null)} style={quietButton}>
              CANCEL
            </button>
          </div>
        </div>
      )}

      {byYear(log.entries).map((g) => (
        <div key={g.year} style={{ marginTop: 10 }}>
          <div style={{ fontSize: 13, fontWeight: 900, color: sub, letterSpacing: 1 }}>{g.year}</div>
          {g.entries.map((x) => {
            const c = logCat(x.category);
            return (
              <div key={x.id} style={{ display: "flex", gap: 10, padding: "8px 0", borderLeft: "2px solid #0080F0", paddingLeft: 10, marginLeft: 4 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 15, fontWeight: 900, color: text }}>
                    {c.icon} {x.title}
                  </div>
                  <div style={{ fontSize: 12, color: sub, fontFamily: "'Barlow', sans-serif" }}>
                    {[dayText(x.done_on), milesText(x.mileage), x.cost_cents != null ? `${costText(x.cost_cents)}${mine && !x.show_cost ? " (private)" : ""}` : ""].filter(Boolean).join(" · ")}
                  </div>
                  {x.shop_name &&
                    (x.shop_id ? (
                      <button onClick={() => open(`biz:${x.shop_id}`)} style={{ background: "none", border: "none", padding: 0, color: "var(--a-3cabfd)", fontSize: 12.5, fontWeight: 800, cursor: "pointer", fontFamily: "'Barlow Condensed', sans-serif" }}>
                        🏪 {x.shop_name} ›
                      </button>
                    ) : (
                      <div style={{ fontSize: 12.5, color: sub }}>📍 {x.shop_name}</div>
                    ))}
                  {x.notes && <div style={{ fontSize: 13, color: dark ? "var(--n-c9d1dc)" : "var(--n-cccccc)", fontFamily: "'Barlow', sans-serif", whiteSpace: "pre-wrap", marginTop: 2 }}>{x.notes}</div>}
                  {mine && (
                    <div style={{ display: "flex", gap: 10, marginTop: 4 }}>
                      <button onClick={() => (setProblem(""), edit(x))} style={tiny}>
                        edit
                      </button>
                      <button disabled={busy === x.id} onClick={() => remove(x)} style={tiny}>
                        delete
                      </button>
                    </div>
                  )}
                </div>
                {x.photo_url && <img src={x.photo_url} alt="" loading="lazy" style={{ width: 64, height: 64, borderRadius: 8, objectFit: "cover", flexShrink: 0 }} />}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

const tiny = { background: "none", border: "none", padding: 0, color: "var(--n-888888)", fontSize: 12, cursor: "pointer", fontFamily: "'Barlow', sans-serif", textDecoration: "underline" };
