// Days and times. TUNR's meets are Georgia meets: "today" is Atlanta's day,
// and a meet's times are the venue's wall clock, whoever is looking and
// whatever the server's clock says.
// Bugs covered (docs/BUG_INVENTORY.md): times shown in the viewer's timezone
// instead of the venue's (dates.js), the flyer prompt's post date in UTC
// ("01:30 UTC on the 13th is still the 12th in Atlanta"), Last Light
// practice handing out today's or tomorrow's question (cfcfdf9), tickets in
// the meet's own timezone (5268d1a), past-midnight ends on Instagram meets,
// the linkup wheel's 12 AM / 12 PM.
//
// The whole file also re-runs itself with the process in other timezones
// (Tokyo, Los Angeles, Lord Howe's half-hour DST, UTC-12), so nothing here may
// depend on the computer's own clock zone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { fc, check, checkAsync, instant } from "./_fc.js";
import { isoInTz, parseLocal, displayTime, displayDate, isHappeningNow, isPast, todayKey, DEFAULT_TZ } from "../../src/lib/dates.js";
import { atlDay, createHandler as lastLightHandler } from "../../api/_routes/last-light.js";
import { questionFor, BANK } from "../../api/_lib/lastLight.js";
import { georgiaDay, eventRow, foundMeetItem, IG_FLAG } from "../../api/_lib/instagram.js";
import { normalizeFlyer, buildUserText } from "../../api/_lib/flyer.js";
import { inForecastRange, FORECAST_DAYS } from "../../src/lib/weather.js";
import { pickedStart } from "../../src/lib/linkupTime.js";

const ZONES = ["America/New_York", "America/Chicago", "America/Los_Angeles", "America/Phoenix", "Pacific/Honolulu", "Europe/London", "Asia/Kolkata", "Australia/Lord_Howe"];
const pad = (n) => String(n).padStart(2, "0");
// A wall-clock time "YYYY-MM-DDTHH:MM" (any real calendar day).
const wall = fc
  .record({ y: fc.integer({ min: 2024, max: 2032 }), m: fc.integer({ min: 1, max: 12 }), d: fc.integer({ min: 1, max: 31 }), h: fc.integer({ min: 0, max: 23 }), min: fc.integer({ min: 0, max: 59 }) })
  .filter(({ y, m, d }) => new Date(Date.UTC(y, m - 1, d)).getUTCDate() === d)
  .map(({ y, m, d, h, min }) => `${y}-${pad(m)}-${pad(d)}T${pad(h)}:${pad(min)}`);
const nyDay = (t) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(t);
const addDays = (key, n) => new Date(Date.parse(`${key}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);

test("Atlanta's day is the same in every module, for any instant (never UTC's day)", async () => {
  await check(
    fc.property(instant, (t) => {
      const want = nyDay(t);
      assert.equal(atlDay(t), want, "last-light");
      assert.equal(georgiaDay(t), want, "instagram");
      assert.equal(todayKey(t), want, "dates");
      // The flyer prompt names the same day.
      const [y, m, d] = want.split("-").map(Number);
      const words = new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" });
      assert.ok(buildUserText({ now: t }).includes(words), `${t.toISOString()}: ${buildUserText({ now: t })} should say ${words}`);
      return true;
    }),
    1000,
    [[new Date("2026-10-13T01:30:00Z")], [new Date("2027-01-01T04:30:00Z")]]
  );
});

test("venue wall times survive the round trip to an instant and back, in any timezone (except the hour a DST jump skips)", async () => {
  await check(
    fc.property(wall, fc.constantFrom(...ZONES), (s, tz) => {
      const back = isoInTz(parseLocal(s, tz), tz);
      if (back === s) return true;
      // Only a time that doesn't exist (the clocks jumped past it) may move,
      // and only by the jump.
      const guess = Date.parse(`${s}:00Z`);
      const offsets = [-864e5, 864e5].map((d) => (Date.parse(`${isoInTz(new Date(guess + d), tz)}:00Z`) - (guess + d)) / 60000);
      const exists = offsets.some((off) => isoInTz(new Date(guess - off * 60000), tz) === s);
      assert.ok(!exists, `${s} exists in ${tz} but came back as ${back}`);
      const moved = Math.abs(Date.parse(`${back}:00Z`) - guess) / 60000;
      assert.ok(moved === 60 || moved === 30, `${s} in ${tz} came back as ${back}`);
      return true;
    }),
    2000
  );
});

test("a meet's time and date read as written at the venue, whatever the viewer's timezone", async () => {
  await check(
    fc.property(wall, fc.constantFrom(...ZONES), (start, timezone) => {
      const ev = { start, timezone, recurrence: null };
      const h = Number(start.slice(11, 13));
      assert.equal(displayTime(ev), `${h % 12 || 12}:${start.slice(14, 16)} ${h >= 12 ? "PM" : "AM"}`);
      const day = new Date(`${start.slice(0, 10)}T12:00:00Z`);
      const want = `${day.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }).toUpperCase()} ${day.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }).toUpperCase()} ${day.getUTCDate()}`;
      assert.equal(displayDate(ev), want);
      return true;
    }),
    1000
  );
});

test("a one-off meet is on now exactly between its start and end at the venue, and past only after its end", async () => {
  await check(
    fc.property(wall, fc.integer({ min: 30, max: 600 }), fc.integer({ min: -900, max: 900 }), fc.constantFrom(...ZONES), (start, lengthMin, offsetMin, timezone) => {
      const s = parseLocal(start, timezone);
      const end = isoInTz(new Date(s.getTime() + lengthMin * 60000), timezone);
      const e = parseLocal(end, timezone);
      const ev = { start, end, timezone, recurrence: null };
      const now = new Date(s.getTime() + offsetMin * 60000);
      assert.equal(isHappeningNow(ev, now), s <= now && now <= e, `${start}–${end} ${timezone} at ${now.toISOString()}`);
      assert.equal(isPast(ev, now), e < now);
      return true;
    }),
    1000
  );
});

test("flyers: the year is Atlanta's current year (next year only for a January meet read in Atlanta's December)", async () => {
  await check(
    fc.property(instant, fc.integer({ min: 1, max: 12 }), fc.integer({ min: 1, max: 28 }), (now, m, d) => {
      const [ay, am] = nyDay(now).split("-").map(Number);
      const year = ay + (am === 12 && m === 1 ? 1 : 0);
      const got = normalizeFlyer({ is_meet: true, date: `1999-${pad(m)}-${pad(d)}` }, now).date;
      assert.equal(got, `${year}-${pad(m)}-${pad(d)}`, `read at ${now.toISOString()} (${nyDay(now)} in Atlanta)`);
      return true;
    }),
    1000,
    // Found by this test: 11:30 PM on New Year's Eve in Atlanta is already
    // next year in UTC, so tonight's flyer was dated a year away.
    [[new Date("2027-01-01T04:30:00Z"), 12, 31]]
  );
});

test("meet weather: a meet is in forecast range by the venue's day, not UTC's (tonight's meet still gets its forecast after 7 PM)", async () => {
  await check(
    fc.property(instant, fc.integer({ min: -3, max: FORECAST_DAYS + 2 }), fc.integer({ min: 0, max: 23 }), (now, ahead, hour) => {
      const start = `${addDays(nyDay(now), ahead)}T${pad(hour)}:00`;
      const days = daysBetween(nyDay(now), start.slice(0, 10));
      assert.equal(inForecastRange(start, now), days >= 0 && days < FORECAST_DAYS - 1, `${start} at ${now.toISOString()}`);
      return true;
    }),
    1000,
    // Found by this test: 9:30 PM Oct 31 in Atlanta, a 10 PM meet that night.
    [[new Date("2026-11-01T01:30:00Z"), 0, 22]]
  );
});

const flyerTimes = fc.record({
  date: wall.map((s) => s.slice(0, 10)),
  startTime: wall.map((s) => s.slice(11, 16)),
  endTime: fc.option(wall.map((s) => s.slice(11, 16))),
});
const nonexistent = (key, hm) => isoInTz(parseLocal(`${key}T${hm}`, DEFAULT_TZ), DEFAULT_TZ) !== `${key}T${hm}`;

test("Instagram meets: flagged for review, and the end is after the start, under a day later, on the flyer's own clock time (past midnight = the next day)", async () => {
  await check(
    fc.property(flyerTimes, ({ date, startTime, endTime }) => {
      const flyer = { date, startTime, endTime, title: "Meet", hosts: [], venue: "Lot", address: "1 Main St", city: "Atlanta, GA" };
      const item = foundMeetItem(flyer, { account: "host", permalink: "https://www.instagram.com/p/x/" });
      assert.equal(item.starts_local, `${date}T${startTime}`);
      assert.equal(item.flag, IG_FLAG, "a watched host's meet always waits in Found meets, flagged unverified (1f97bca)");
      if (endTime) {
        assert.ok(item.ends_local > item.starts_local, `${item.starts_local} → ${item.ends_local}`);
        assert.equal(item.ends_local.slice(11), endTime);
        assert.ok(daysBetween(date, item.ends_local.slice(0, 10)) <= 1);
      }
      const row = eventRow(flyer, { lat: 33.7, lng: -84.4 }, { account: "host", permalink: "https://www.instagram.com/p/x/", imageUrl: "https://x.supabase.co/a.jpg" });
      if (endTime && row.end_at) {
        const s = new Date(row.start_at);
        const e = new Date(row.end_at);
        assert.ok(e > s && e - s <= 25 * 3600e3, `${row.start_at} → ${row.end_at}`);
        // The end reads as the flyer's end time in Atlanta (unless that time doesn't exist that night).
        const endDay = isoInTz(e, DEFAULT_TZ).slice(0, 10);
        if (!nonexistent(endDay, endTime)) assert.equal(isoInTz(e, DEFAULT_TZ).slice(11), endTime, `${date} ${startTime}–${endTime} ended at ${isoInTz(e, DEFAULT_TZ)}`);
      }
      return true;
    }),
    1500,
    // The night the clocks go back: 11 PM to 2 AM must end at 2 AM, not 1 AM.
    [[{ date: "2026-10-31", startTime: "23:00", endTime: "02:00" }]]
  );
});

test("Last Light: practice never hands out today's or tomorrow's question (anything that is today's within the next 23 hours), and never checks or reveals one", async () => {
  const res = () => {
    const r = { statusCode: 0, body: null, headers: {} };
    r.status = (c) => ((r.statusCode = c), r);
    r.json = (b) => ((r.body = b), r);
    r.setHeader = (k, v) => (r.headers[k] = v);
    return r;
  };
  await checkAsync(
    fc.asyncProperty(instant, fc.array(fc.constantFrom(...BANK.map((q) => q.id)), { maxLength: BANK.length + 2 }), async (now, skip) => {
      const handler = lastLightHandler({ env: {}, now: () => now });
      const live = new Set([0, 1, 6, 12, 18, 22.99].map((h) => questionFor(atlDay(new Date(now.getTime() + h * 3600e3))).id));
      const r = res();
      await handler({ method: "POST", headers: {}, body: { action: "practice", skip } }, r);
      assert.equal(r.statusCode, 200);
      assert.ok(!live.has(r.body.question.id), `${now.toISOString()}: practice gave ${r.body.question.id}`);
      for (const id of live) {
        for (const action of ["check", "reveal"]) {
          const c = res();
          await handler({ method: "POST", headers: {}, body: { action, id, text: "civic", keys: [] } }, c);
          assert.equal(c.statusCode, 404, `${action} ${id}`);
        }
      }
      return true;
    }),
    150
  );
});

test("Last Light: anything that isn't a known request is bad_request, never a crash", async () => {
  const junk = fc.oneof(fc.string(), fc.json(), fc.array(fc.anything(), { maxLength: 3 }), fc.dictionary(fc.string({ maxLength: 6 }), fc.anything(), { maxKeys: 4 }), fc.constantFrom(null, undefined, 0, true, "[]", "{"));
  await checkAsync(
    fc.asyncProperty(junk, async (body) => {
      const r = { statusCode: 0, body: null, headers: {} };
      r.status = (c) => ((r.statusCode = c), r);
      r.json = (b) => ((r.body = b), r);
      r.setHeader = () => {};
      await lastLightHandler({ env: {}, now: () => new Date("2026-12-07T15:00:00Z") })({ method: "POST", headers: {}, body }, r);
      const action = body && typeof body === "object" && !Array.isArray(body) ? String(body.action || "") : typeof body === "string" ? (() => { try { const p = JSON.parse(body); return p && typeof p === "object" && !Array.isArray(p) ? String(p.action || "") : ""; } catch { return ""; } })() : "";
      if (!["practice", "check", "reveal", "today", "answer", "park"].includes(action)) assert.deepEqual([r.statusCode, r.body], [400, { error: "bad_request" }], JSON.stringify(body));
      else assert.ok([200, 400, 401, 404, 503].includes(r.statusCode), `${JSON.stringify(body)} → ${r.statusCode}`);
      return true;
    }),
    400
  );
});

test("the linkup wheel: 12 AM is midnight, 12 PM is noon, and the pick lands today or tomorrow at that clock time", async () => {
  await check(
    fc.property(instant, fc.constantFrom("today", "tomorrow"), fc.integer({ min: 1, max: 12 }), fc.integer({ min: 0, max: 11 }).map((n) => n * 5), fc.constantFrom("AM", "PM"), (now, day, hour, minute, ampm) => {
      const start = pickedStart({ day, hour, minute, ampm }, now);
      const h24 = (hour % 12) + (ampm === "PM" ? 12 : 0);
      const want = new Date(now);
      if (day === "tomorrow") want.setDate(want.getDate() + 1);
      // Same calendar day on the phone's clock; the hour unless DST skipped it.
      assert.equal(start.toDateString(), want.toDateString());
      if (start.getHours() !== h24) assert.equal(start.getHours(), h24 + 1, "only a skipped hour moves");
      else assert.equal(start.getMinutes(), minute);
      return true;
    }),
    800
  );
});

// Re-run this file with the process in other timezones.
if (!process.env.TUNR_TZ_CHILD) {
  test("all of the above hold with the computer's clock in other timezones", () => {
    const file = fileURLToPath(import.meta.url);
    for (const TZ of ["Asia/Tokyo", "America/Los_Angeles", "Australia/Lord_Howe", "Etc/GMT+12", "UTC"]) {
      const r = spawnSync(process.execPath, ["--test", file], { env: { ...process.env, TZ, TUNR_TZ_CHILD: "1" }, encoding: "utf8" });
      assert.equal(r.status, 0, `TZ=${TZ}:\n${(r.stdout || "").split("\n").filter((l) => /not ok|Counterexample|AssertionError|expected|actual/.test(l)).slice(0, 12).join("\n")}`);
    }
  });
}
