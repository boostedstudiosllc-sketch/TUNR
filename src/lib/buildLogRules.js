// Build log (148_build_log.sql): categories, words and checks for the
// screens. No database imports, so tests can load it.
import { MOD_CATS } from "./buildSheet.js";

export const LOG_CATS = [...MOD_CATS, ["maintenance", "🛠️", "Maintenance"]];
const BY_ID = Object.fromEntries(LOG_CATS.map(([id, icon, name]) => [id, { id, icon, name }]));
export const logCat = (id) => BY_ID[id] || BY_ID.other;

export const costText = (cents) => (cents == null ? "" : `$${(Number(cents) / 100).toLocaleString("en-US", { maximumFractionDigits: Number(cents) % 100 ? 2 : 0, minimumFractionDigits: Number(cents) % 100 ? 2 : 0 })}`);
export const milesText = (m) => (m == null ? "" : `${Number(m).toLocaleString("en-US")} mi`);
export const dayText = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

// Entries grouped by year, newest first: [{ year, entries }].
export function byYear(entries) {
  const out = [];
  for (const e of entries || []) {
    const y = String(e.done_on || "").slice(0, 4);
    const last = out[out.length - 1];
    if (last?.year === y) last.entries.push(e);
    else out.push({ year: y, entries: [e] });
  }
  return out;
}

// "$1,250" → 125000 cents; "" → null; nonsense → NaN.
export function parseCost(text) {
  const s = String(text ?? "").replace(/[$,\s]/g, "");
  if (!s) return null;
  return /^\d+(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : NaN;
}

const ERRORS = {
  not_signed_in: "Sign in to keep a build log.",
  not_your_car: "That's not your car.",
  bad_date: "Pick the date it was done (not in the future).",
  bad_title: "Say what was done (2–80 characters).",
  bad_category: "Pick a category.",
  too_long: "Notes are up to 500 characters and the shop name up to 60.",
  bad_value: "Check the date, mileage and cost.",
  bad_shop: "That shop isn't on TUNR any more. Type its name instead.",
  bad_photo: "Upload the photo again.",
  too_many: "A car's build log holds up to 200 entries.",
  rate_limited: "That's a lot of entries at once. Try again in an hour.",
  not_found: "That entry is gone.",
};
export const logError = (code, what = "Couldn't save that entry.") => ERRORS[code] || `${what} (${String(code || "unknown").replace(/_/g, " ")})`;

// The same checks as the database, so the form can say what's wrong first.
export function entryProblem(f, today = new Date().toISOString().slice(0, 10)) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f?.done_on || "") || f.done_on > today) return ERRORS.bad_date;
  if (String(f.title || "").trim().length < 2) return ERRORS.bad_title;
  if (!BY_ID[f.category]) return ERRORS.bad_category;
  if (f.mileage !== "" && f.mileage != null && !/^\d{1,7}$/.test(String(f.mileage))) return ERRORS.bad_value;
  if (Number.isNaN(parseCost(f.cost))) return "Cost is a dollar amount, like 650 or 1,250.50.";
  return "";
}
