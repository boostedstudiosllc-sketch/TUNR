import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  DEFAULT_DETAIL_SETTINGS,
  detailMinutes,
  durationLabel,
  openDaysLabel,
  monthCells,
  daySlots,
  settingsFromRow,
  shiftMonth,
  currentMonth,
  shortDayLabel,
} from "../src/lib/detailRules.js";
import { friendlyWriteError } from "../src/lib/errors.js";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
// Monday Jan 5 2027, 9 AM Atlanta.
const NOW = new Date("2027-01-05T14:00:00Z");

test("every day of the month shows; only Thursday, Friday and Saturday can be picked", () => {
  const cells = monthCells(2027, 1, DEFAULT_DETAIL_SETTINGS, NOW).filter(Boolean);
  assert.equal(cells.length, 31, "all 31 days are on the calendar, none hidden");
  for (const c of cells) {
    const dow = new Date(`${c.key}T12:00:00Z`).getUTCDay();
    if (![4, 5, 6].includes(dow)) assert.equal(c.why, "closed", `${c.key} is greyed out as unavailable`);
    if (c.open) assert.ok([4, 5, 6].includes(dow), `${c.key} is open only on Thu–Sat`);
  }
  // Jan 2027 starts on a Friday: five blanks before it.
  assert.equal(monthCells(2027, 1, DEFAULT_DETAIL_SETTINGS, NOW).findIndex(Boolean), 5);
  assert.equal(cells.find((c) => c.key === "2027-01-07").open, true, "Thursday the 7th is open");
  assert.equal(cells.find((c) => c.key === "2027-01-02").why, "past", "past Saturdays can't be picked");
  assert.equal(cells.find((c) => c.key === "2027-01-06").why, "closed", "Wednesday is unavailable");
});

test("opening another weekday later is only a setting", () => {
  const withMonday = { ...DEFAULT_DETAIL_SETTINGS, openDays: [1, 4, 5, 6] };
  assert.equal(monthCells(2027, 1, withMonday, NOW).find((c) => c?.key === "2027-01-11").open, true);
  assert.equal(openDaysLabel([4, 5, 6]), "Thursday, Friday and Saturday");
  assert.equal(openDaysLabel([1, 4, 5, 6]), "Monday, Thursday, Friday and Saturday");
  assert.deepEqual(settingsFromRow({ open_days: [4, 5, 6], day_start: "09:00:00", day_end: "18:00:00", lead_hours: 12, max_days_ahead: 60 }), DEFAULT_DETAIL_SETTINGS);
  assert.deepEqual(settingsFromRow(null), DEFAULT_DETAIL_SETTINGS);
});

test("days past the booking window aren't open yet", () => {
  const march = monthCells(2027, 3, DEFAULT_DETAIL_SETTINGS, NOW).filter(Boolean);
  assert.equal(march.find((c) => c.key === "2027-03-04").open, true, "59 days out is open");
  assert.equal(march.find((c) => c.key === "2027-03-11").why, "too_far", "beyond 60 days is not yet");
});

test("start times: on the hour, from 9, finished by 6, matching the database", () => {
  assert.equal(detailMinutes("Express Detail"), 90);
  assert.equal(detailMinutes("Deep Clean", ["Engine bay"]), 210);
  assert.equal(detailMinutes("Showroom Detail"), 360);
  assert.equal(detailMinutes("Not sure yet"), 180);
  assert.equal(durationLabel(210), "3h 30m");
  assert.equal(durationLabel(180), "3 hours");
  const deep = daySlots("2027-01-07", 180, [], DEFAULT_DETAIL_SETTINGS, NOW).map((s) => s.label);
  assert.deepEqual(deep, ["9:00 AM", "10:00 AM", "11:00 AM", "12:00 PM", "1:00 PM", "2:00 PM", "3:00 PM"]);
  const showroom = daySlots("2027-01-07", 360, [], DEFAULT_DETAIL_SETTINGS, NOW).map((s) => s.label);
  assert.deepEqual(showroom, ["9:00 AM", "10:00 AM", "11:00 AM", "12:00 PM"]);
  assert.deepEqual(daySlots("2027-01-06", 90, [], DEFAULT_DETAIL_SETTINGS, NOW), [], "no times on a closed day");
  // Atlanta time, also across the March clock change.
  const [first] = daySlots("2027-03-13", 90, [], DEFAULT_DETAIL_SETTINGS, NOW);
  assert.equal(first.start.toISOString(), "2027-03-13T14:00:00.000Z");
  const [after] = daySlots("2027-03-18", 90, [], DEFAULT_DETAIL_SETTINGS, NOW);
  assert.equal(after.start.toISOString(), "2027-03-18T13:00:00.000Z");
});

test("taken and too-soon times can't be picked; a fully booked day says so", () => {
  const busy = [{ starts_at: "2027-01-07T15:00:00Z", ends_at: "2027-01-07T18:00:00Z" }]; // 10 AM–1 PM
  const slots = daySlots("2027-01-07", 90, busy, DEFAULT_DETAIL_SETTINGS, NOW);
  const state = Object.fromEntries(slots.map((s) => [s.label, s.open]));
  assert.equal(state["9:00 AM"], false, "9–10:30 would run into the 10 AM booking");
  assert.equal(state["12:00 PM"], false);
  assert.equal(state["1:00 PM"], true, "free once it ends");
  assert.ok(slots.find((s) => s.label === "10:00 AM").taken);
  // 12-hour lead: at 9:30 PM Wednesday, Thursday 9 AM is too soon but 10 AM isn't.
  const late = new Date("2027-01-07T02:30:00Z");
  const thu = daySlots("2027-01-07", 90, [], DEFAULT_DETAIL_SETTINGS, late);
  assert.equal(thu.find((s) => s.label === "9:00 AM").tooSoon, true);
  assert.equal(thu.find((s) => s.label === "10:00 AM").open, true);
  const allDay = [{ starts_at: "2027-01-08T14:00:00Z", ends_at: "2027-01-08T23:00:00Z" }];
  assert.equal(monthCells(2027, 1, DEFAULT_DETAIL_SETTINGS, NOW, allDay).find((c) => c?.key === "2027-01-08").why, "full");
  // Today, when it's too late to book, isn't "full".
  const satNight = new Date("2027-01-09T20:00:00Z");
  assert.equal(monthCells(2027, 1, DEFAULT_DETAIL_SETTINGS, satNight).find((c) => c?.key === "2027-01-09").why, "too_soon");
});

test("month paging and labels", () => {
  assert.deepEqual(shiftMonth([2026, 12], 1), [2027, 1]);
  assert.deepEqual(shiftMonth([2027, 1], -1), [2026, 12]);
  assert.deepEqual(currentMonth(new Date("2027-01-01T03:00:00Z")), [2026, 12], "Atlanta's month, not UTC's");
  assert.equal(shortDayLabel("2027-01-07"), "Thu, Jan 7");
});

test("booking errors read in plain words", () => {
  assert.match(friendlyWriteError({ message: "detail_day_closed" }, "x"), /isn't booking that day/);
  assert.match(friendlyWriteError({ message: "detail_slot_taken" }, "x"), /just booked that time/);
  assert.match(friendlyWriteError({ message: "detail_too_many" }, "x"), /two details booked/);
  assert.match(friendlyWriteError({ message: "detail_outside_hours" }, "x"), /before closing/);
});

test("the booking screen shows closed days greyed out, not hidden, and books through the database", () => {
  const screen = src("src/components/DetailingRequest.jsx");
  assert.match(screen, /disabled=\{!c\.open\}/, "closed days are on the calendar but can't be tapped");
  assert.match(screen, /Other days are unavailable for now/);
  assert.match(screen, /bookDetail\(\{ service, addons, car, start, area, phone, email, notes/);
  assert.doesNotMatch(screen, /WHEN WORKS FOR YOU/);
  const settings = src("src/components/SettingsScreen.jsx");
  assert.match(settings, /case "detailBookings":\n\s*return <DetailBookingsAdmin/);
});
