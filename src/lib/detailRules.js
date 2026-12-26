// Boosted Detailing booking calendar: which days and start times can be
// picked. Plain functions (no Supabase) so they can be unit tested. The
// database enforces the same rules (181_detail_bookings.sql); keep them in step.
import { parseLocal, todayKey } from "./dates.js";

export const DETAIL_TZ = "America/New_York";

// Used until the real settings load (and if they can't).
export const DEFAULT_DETAIL_SETTINGS = {
  openDays: [4, 5, 6], // Thursday, Friday, Saturday (0 = Sunday)
  dayStart: "09:00",
  dayEnd: "18:00",
  leadHours: 12,
  maxDaysAhead: 60,
};

export const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const TIER_MINUTES = { "Express Detail": 90, "Deep Clean": 180, "Showroom Detail": 360, "Not sure yet": 180 };
export const ADDON_MINUTES = 30;

// How long a detail holds the calendar, in minutes.
export function detailMinutes(service, addons = []) {
  return (TIER_MINUTES[service] ?? 180) + ADDON_MINUTES * addons.length;
}

export function durationLabel(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h} hour${h === 1 ? "" : "s"}`;
}

// "Thursday, Friday and Saturday"
export function openDaysLabel(openDays) {
  const names = [...openDays].sort((a, b) => a - b).map((d) => WEEKDAY_NAMES[d]);
  if (!names.length) return "No days";
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export function settingsFromRow(row) {
  if (!row) return DEFAULT_DETAIL_SETTINGS;
  return {
    openDays: (row.open_days || []).map(Number),
    dayStart: String(row.day_start || "09:00").slice(0, 5),
    dayEnd: String(row.day_end || "18:00").slice(0, 5),
    leadHours: row.lead_hours ?? 12,
    maxDaysAhead: row.max_days_ahead ?? 60,
  };
}

const pad = (n) => String(n).padStart(2, "0");
const keyOf = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const dowOfKey = (key) => new Date(`${key}T12:00:00Z`).getUTCDay();
const addDays = (key, n) => {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const minutesOf = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

// The month grid: blanks before the 1st, then one cell per day. Every day is
// shown; a day can't be picked when it's a closed weekday, past, too far out
// or fully booked. `why` says which, for the screen reader and the legend.
export function monthCells(year, month, settings = DEFAULT_DETAIL_SETTINGS, now = new Date(), busy = [], minutes = 180) {
  const first = keyOf(year, month, 1);
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const today = todayKey(now, DETAIL_TZ);
  const last = addDays(today, settings.maxDaysAhead);
  const cells = Array.from({ length: dowOfKey(first) }, () => null);
  for (let d = 1; d <= days; d++) {
    const key = keyOf(year, month, d);
    let why = null;
    if (!settings.openDays.includes(dowOfKey(key))) why = "closed";
    else if (key < today) why = "past";
    else if (key > last) why = "too_far";
    else {
      const slots = daySlots(key, minutes, busy, settings, now);
      // "Full" only when bookings fill it, not when it's just too soon.
      if (!slots.some((s) => s.open)) why = slots.some((s) => s.taken && !s.tooSoon) ? "full" : "too_soon";
    }
    cells.push({ key, day: d, open: !why, why, today: key === today });
  }
  return cells;
}

// Start times on one day, every hour from opening until the detail would
// run past closing. Each says whether it can be picked.
export function daySlots(key, minutes, busy = [], settings = DEFAULT_DETAIL_SETTINGS, now = new Date()) {
  if (!settings.openDays.includes(dowOfKey(key))) return [];
  const earliest = now.getTime() + settings.leadHours * 3600e3;
  const latest = now.getTime() + settings.maxDaysAhead * 864e5;
  const out = [];
  for (let m = minutesOf(settings.dayStart); m + minutes <= minutesOf(settings.dayEnd); m += 60) {
    const start = parseLocal(`${key}T${pad(Math.floor(m / 60))}:${pad(m % 60)}`, DETAIL_TZ);
    const end = new Date(start.getTime() + minutes * 60e3);
    const taken = busy.some((b) => new Date(b.starts_at) < end && new Date(b.ends_at) > start);
    const tooSoon = start.getTime() < earliest;
    out.push({ start, end, label: timeLabel(start), open: !taken && !tooSoon && start.getTime() <= latest, taken, tooSoon });
  }
  return out;
}

export function timeLabel(date) {
  return new Intl.DateTimeFormat("en-US", { timeZone: DETAIL_TZ, hour: "numeric", minute: "2-digit" }).format(date);
}

export function dayLabel(dateOrKey) {
  const date = typeof dateOrKey === "string" ? new Date(`${dateOrKey}T12:00:00Z`) : dateOrKey;
  const tz = typeof dateOrKey === "string" ? "UTC" : DETAIL_TZ;
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "long", month: "long", day: "numeric" }).format(date);
}

export function monthLabel(year, month) {
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(Date.UTC(year, month - 1, 15)));
}

// This month in Atlanta, as [year, month].
export function currentMonth(now = new Date()) {
  const [y, m] = todayKey(now, DETAIL_TZ).split("-").map(Number);
  return [y, m];
}

export function shiftMonth([y, m], n) {
  const t = y * 12 + (m - 1) + n;
  return [Math.floor(t / 12), (t % 12) + 1];
}

// "Thu, Jan 8"
export function shortDayLabel(key) {
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }).format(new Date(`${key}T12:00:00Z`));
}
