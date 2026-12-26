import { useEffect, useMemo, useState } from "react";
import {
  DETAIL_TIERS,
  DETAIL_ADDONS,
  DETAIL_SPONSORS,
  bookDetail,
  loadDetailSettings,
  loadDetailBusy,
  loadMyDetailBookings,
  cancelDetailBooking,
} from "../lib/feedback.js";
import {
  DEFAULT_DETAIL_SETTINGS,
  settingsFromRow,
  detailMinutes,
  durationLabel,
  openDaysLabel,
  monthCells,
  daySlots,
  dayLabel,
  shortDayLabel,
  monthLabel,
  currentMonth,
  shiftMonth,
} from "../lib/detailRules.js";
import { parseLocal } from "../lib/dates.js";
import { loadVehicles } from "../lib/store.js";
import Sheet, { sheetTitle, muted, label, field, bigButton, quietButton } from "./Sheet.jsx";

const carName = (c) => [c.year, c.make, c.model].filter(Boolean).join(" ");

// Book Boosted Detailing: pick a detail, then a day on the calendar and a
// start time. Only the open weekdays can be picked (Thursday to Saturday for
// now); the other days still show, greyed out, so opening more later is just
// a setting (181_detail_bookings.sql). The booking also lands in the admin
// inbox, and replies come back as an alert.
export default function DetailingRequest({ user, onClose, onToast, onNeedAccount }) {
  const [service, setService] = useState("Deep Clean");
  const [addons, setAddons] = useState([]);
  const [cars, setCars] = useState([]);
  const [car, setCar] = useState("");
  const [settings, setSettings] = useState(DEFAULT_DETAIL_SETTINGS);
  const [month, setMonth] = useState(() => currentMonth());
  const [busyTimes, setBusyTimes] = useState([]);
  const [day, setDay] = useState(null);
  const [start, setStart] = useState(null);
  const [mine, setMine] = useState([]);
  const [calError, setCalError] = useState("");
  const [area, setArea] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(null);
  const minutes = detailMinutes(service, addons);

  useEffect(() => {
    if (!user) return;
    loadVehicles(user.id)
      .then((list) => {
        setCars(list);
        if (list[0]) setCar(carName(list[0]));
      })
      .catch((e) => setError(e.message));
    loadMyDetailBookings(user.id)
      .then(setMine)
      .catch((e) => setError(e.message));
  }, [user?.id]);

  useEffect(() => {
    loadDetailSettings()
      .then((row) => row && setSettings(settingsFromRow(row)))
      .catch((e) => setCalError(e.message));
  }, []);

  // Taken times for the month on screen (a day either side for time zones).
  function loadBusyMonth() {
    const [y, m] = month;
    const from = parseLocal(`${y}-${String(m).padStart(2, "0")}-01T00:00`);
    const [ny, nm] = shiftMonth(month, 1);
    const to = parseLocal(`${ny}-${String(nm).padStart(2, "0")}-02T00:00`);
    setCalError("");
    return loadDetailBusy(from, to)
      .then(setBusyTimes)
      .catch((e) => setCalError(e.message));
  }
  useEffect(() => {
    if (user) loadBusyMonth();
  }, [user?.id, month[0], month[1]]);

  const cells = useMemo(() => monthCells(month[0], month[1], settings, new Date(), busyTimes, minutes), [month, settings, busyTimes, minutes]);
  const slots = useMemo(() => (day ? daySlots(day, minutes, busyTimes, settings) : []), [day, minutes, busyTimes, settings]);

  // A longer detail can push the picked time past closing or into a booking.
  useEffect(() => {
    if (start && !slots.some((s) => s.open && s.start.getTime() === start.getTime())) setStart(null);
  }, [slots]);

  const thisMonth = currentMonth();
  const lastMonth = currentMonth(new Date(Date.now() + settings.maxDaysAhead * 864e5));
  const atFirst = month[0] * 12 + month[1] <= thisMonth[0] * 12 + thisMonth[1];
  const atLast = month[0] * 12 + month[1] >= lastMonth[0] * 12 + lastMonth[1];

  async function send() {
    if (!start) {
      setError("Pick a day and a start time on the calendar first.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await bookDetail({ service, addons, car, start, area, phone, email, notes: notes.trim() });
      setSent(start);
      onToast("🧽 Detail booked");
    } catch (e) {
      setError(e.message);
      // Someone may have just taken it: show the latest.
      loadBusyMonth();
    } finally {
      setBusy(false);
    }
  }

  async function cancel(b) {
    if (!window.confirm(`Cancel your ${b.service} on ${dayLabel(new Date(b.starts_at))}?`)) return;
    try {
      await cancelDetailBooking(b.id);
      setMine((list) => list.filter((x) => x.id !== b.id));
      onToast("Booking cancelled");
      loadBusyMonth();
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <Sheet onClose={onClose} label="Book a detail" zIndex={320}>
      <div style={sheetTitle}>🧽 BOOK A DETAIL</div>
      {!user ? (
        <>
          <div style={{ ...muted, marginTop: 6 }}>Sign in to book Boosted Detailing. We confirm right here in the app.</div>
          <button className="action-btn" onClick={onNeedAccount} style={{ ...bigButton, marginTop: 14 }}>SIGN IN</button>
        </>
      ) : sent ? (
        <>
          <div style={{ ...muted, color: "var(--n-dddddd)", marginTop: 6 }}>
            You're booked for <b>{dayLabel(sent)} at {timeLabelOf(sent)}</b>. Boosted Detailing will confirm the
            final price before starting. You'll get an alert if anything changes, and replies show in Settings →
            Contact us. To cancel, open Book a detail again.
          </div>
          <button className="action-btn" onClick={onClose} style={{ ...bigButton, marginTop: 14 }}>DONE</button>
        </>
      ) : (
        <>
          <div style={{ ...muted, marginTop: 4 }}>
            Pick your detail, then a day and time. Your{" "}
            <b style={{ color: "var(--a-3cabfd)" }}>10% TUNR discount</b> is included automatically.
          </div>

          {mine.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <div style={label}>YOUR BOOKING{mine.length > 1 ? "S" : ""}</div>
              {mine.map((b) => (
                <div key={b.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", marginBottom: 6, borderRadius: 12, background: "var(--n-121212)", border: "1px solid #0080F0" }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 16, fontWeight: 900, color: "var(--n-f0f0f0)", fontFamily: "'Barlow Condensed', sans-serif", letterSpacing: 0.5 }}>
                      {dayLabel(new Date(b.starts_at))} · {timeLabelOf(new Date(b.starts_at))}
                    </div>
                    <div style={{ ...muted, fontSize: 12.5 }}>
                      {b.service}
                      {b.addons?.length ? ` + ${b.addons.join(", ")}` : ""} · {b.car}
                    </div>
                  </div>
                  <button onClick={() => cancel(b)} style={{ ...chip, color: "var(--a-f87171)" }}>Cancel</button>
                </div>
              ))}
            </div>
          )}

          <div style={{ ...label, marginTop: 14 }}>PICK A DETAIL</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {DETAIL_TIERS.map((t) => {
              const on = service === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setService(t.id)}
                  aria-pressed={on}
                  style={{ position: "relative", textAlign: "left", padding: "12px 14px", borderRadius: 14, cursor: "pointer", background: on ? "linear-gradient(160deg, rgba(0,128,240,0.18), var(--n-121212))" : "var(--n-121212)", border: `${on ? 2 : 1}px solid ${on ? "#0080F0" : "var(--n-262626)"}`, color: "var(--n-f0f0f0)", fontFamily: "'Barlow Condensed', sans-serif" }}
                >
                  {t.popular && <span style={{ position: "absolute", top: -9, right: 12, fontSize: 10, fontWeight: 900, letterSpacing: 1.2, background: "#FACC15", color: "#111", borderRadius: 5, padding: "2px 7px" }}>MOST POPULAR</span>}
                  <span style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
                    <span style={{ fontSize: 20, fontWeight: 900, letterSpacing: 1 }}>{t.name}</span>
                    <span style={{ fontSize: 22, fontWeight: 900 }}>
                      ${t.price}
                      <span style={{ display: "block", fontSize: 11, fontWeight: 800, color: "var(--a-3cabfd)", textAlign: "right" }}>${(t.price * 0.9).toFixed(2)} with TUNR</span>
                    </span>
                  </span>
                  <span style={{ display: "block", fontSize: 13, color: "var(--n-b9c2cf)", fontFamily: "'Barlow', sans-serif" }}>
                    {t.blurb} · {t.time}
                  </span>
                  {on && (
                    <span style={{ display: "block", marginTop: 8 }}>
                      {t.includes.map((x, i) => (
                        <span key={x} style={{ display: "block", fontSize: 13, color: i === 0 && x.endsWith(":") ? "var(--a-7fc4ff)" : "var(--n-dddddd)", fontFamily: "'Barlow', sans-serif", lineHeight: 1.5 }}>
                          {i === 0 && x.endsWith(":") ? x : `✓ ${x}`}
                        </span>
                      ))}
                    </span>
                  )}
                </button>
              );
            })}
            <button onClick={() => setService("Not sure yet")} aria-pressed={service === "Not sure yet"} style={{ ...chip, ...(service === "Not sure yet" ? chipOn : {}), alignSelf: "flex-start" }}>
              Not sure yet: help me pick (we hold 3 hours)
            </button>
          </div>

          <div style={{ ...label, marginTop: 14 }}>ADD-ONS (OPTIONAL)</div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {DETAIL_ADDONS.filter(([name]) => !(service === "Showroom Detail" && name === "Engine bay")).map(([name, price]) => {
              const on = addons.includes(name);
              return (
                <button key={name} aria-pressed={on} onClick={() => setAddons((a) => (on ? a.filter((x) => x !== name) : [...a, name]))} style={{ ...chip, ...(on ? chipOn : {}) }}>
                  {on ? "✓ " : "+ "}
                  {name} · ${price}
                </button>
              );
            })}
          </div>
          <div style={{ ...muted, fontSize: 12, marginTop: 6 }}>Prices are for cars; SUVs and trucks are a little more. We confirm the final price before we start.</div>

          <div style={{ ...label, marginTop: 16 }}>PICK A DAY</div>
          <div style={{ ...muted, fontSize: 12.5, marginBottom: 8 }}>
            Open {openDaysLabel(settings.openDays)}. Other days are unavailable for now. This detail takes about{" "}
            {durationLabel(minutes)}.
          </div>
          <div style={{ padding: 10, borderRadius: 14, background: "var(--n-101010)", border: "1px solid var(--n-222222)" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
              <button aria-label="Previous month" disabled={atFirst} onClick={() => setMonth((m) => shiftMonth(m, -1))} style={{ ...navBtn, opacity: atFirst ? 0.3 : 1 }}>‹</button>
              <div style={{ fontSize: 17, fontWeight: 900, letterSpacing: 1, color: "var(--n-f0f0f0)", fontFamily: "'Barlow Condensed', sans-serif" }}>
                {monthLabel(month[0], month[1]).toUpperCase()}
              </div>
              <button aria-label="Next month" disabled={atLast} onClick={() => setMonth((m) => shiftMonth(m, 1))} style={{ ...navBtn, opacity: atLast ? 0.3 : 1 }}>›</button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4 }}>
              {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
                <div key={i} style={{ textAlign: "center", fontSize: 11, fontWeight: 800, letterSpacing: 1, color: settings.openDays.includes(i) ? "var(--a-3cabfd)" : "var(--n-555555)", padding: "2px 0 4px" }}>
                  {d}
                </div>
              ))}
              {cells.map((c, i) =>
                !c ? (
                  <div key={`b${i}`} />
                ) : (
                  <button
                    key={c.key}
                    disabled={!c.open}
                    aria-pressed={day === c.key}
                    aria-label={`${dayLabel(c.key)}${c.open ? "" : `, ${WHY[c.why]}`}`}
                    onClick={() => {
                      setDay(c.key);
                      setStart(null);
                    }}
                    style={{
                      ...dayCell,
                      ...(c.open ? dayOpen : dayShut),
                      ...(day === c.key ? dayOn : {}),
                      ...(c.today && day !== c.key ? { boxShadow: "inset 0 0 0 1px var(--n-555555)" } : {}),
                    }}
                  >
                    <span style={{ textDecoration: c.why === "closed" ? "line-through" : "none" }}>{c.day}</span>
                    {c.why === "full" && <span style={{ display: "block", fontSize: 8.5, letterSpacing: 0.5 }}>FULL</span>}
                  </button>
                )
              )}
            </div>
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginTop: 10, fontSize: 11.5, color: "var(--n-8a94a3)" }}>
              <span><span style={{ ...legendDot, background: "rgba(0,128,240,0.25)", borderColor: "#0080F0" }} /> Open</span>
              <span><span style={{ ...legendDot }} /> Unavailable</span>
            </div>
          </div>
          {calError && (
            <div role="alert" style={{ ...muted, color: "var(--a-f87171)", marginTop: 8 }}>
              {calError}{" "}
              <button onClick={loadBusyMonth} style={{ ...chip, minHeight: 28, padding: "4px 10px" }}>TRY AGAIN</button>
            </div>
          )}

          {day && (
            <>
              <div style={{ ...label, marginTop: 14 }}>PICK A START TIME · {dayLabel(day).toUpperCase()}</div>
              {slots.some((t) => t.open) ? (
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {slots.map((t) => {
                    const on = start && start.getTime() === t.start.getTime();
                    return (
                      <button
                        key={t.label}
                        disabled={!t.open}
                        aria-pressed={!!on}
                        onClick={() => setStart(t.start)}
                        style={{ ...chip, ...(on ? chipOn : {}), ...(t.open ? {} : { opacity: 0.35, textDecoration: "line-through", cursor: "not-allowed" }) }}
                      >
                        {t.label}
                        {t.taken ? " · booked" : ""}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div style={{ ...muted, fontSize: 13 }}>No start times left that day for a detail this long. Try another day.</div>
              )}
              <div style={{ ...muted, fontSize: 12, marginTop: 6 }}>Done by {settings.dayEnd === "18:00" ? "6 PM" : settings.dayEnd}. Times are Atlanta time.</div>
            </>
          )}

          <div style={{ ...label, marginTop: 14 }}>YOUR CAR</div>
          {cars.length > 1 && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 6 }}>
              {cars.map((c) => (
                <button key={c.id} onClick={() => setCar(carName(c))} style={{ ...chip, ...(car === carName(c) ? chipOn : {}) }}>
                  {carName(c)}
                </button>
              ))}
            </div>
          )}
          <input style={field} maxLength={80} placeholder="Year, make and model" value={car} onChange={(e) => setCar(e.target.value)} />


          <div style={{ ...label, marginTop: 14 }}>YOUR AREA (OPTIONAL)</div>
          <input style={field} maxLength={80} placeholder="e.g. Marietta" value={area} onChange={(e) => setArea(e.target.value)} />

          <div style={{ ...label, marginTop: 14 }}>PHONE (OPTIONAL)</div>
          <input style={field} type="tel" maxLength={20} placeholder="To text you back faster" value={phone} onChange={(e) => setPhone(e.target.value)} />

          <div style={{ ...label, marginTop: 14 }}>EMAIL FOR A REPLY (OPTIONAL)</div>
          <input style={field} type="email" maxLength={254} placeholder="Leave empty to use your account email" value={email} onChange={(e) => setEmail(e.target.value)} />

          <div style={{ ...label, marginTop: 14 }}>ANYTHING ELSE? (OPTIONAL)</div>
          <textarea
            style={{ ...field, minHeight: 80 }}
            maxLength={1000}
            placeholder="Pet hair, stains, swirl marks, a show coming up…"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />

          <div style={{ marginTop: 16, padding: "10px 12px", borderRadius: 12, background: "var(--n-101010)", border: "1px solid var(--n-222222)" }}>
            <div style={{ fontSize: 10.5, fontWeight: 900, letterSpacing: 1.5, color: "var(--n-8a94a3)" }}>PRODUCTS FROM OUR SPONSORS</div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
              {DETAIL_SPONSORS.map((name) => (
                <span key={name} style={{ fontSize: 13, fontWeight: 900, letterSpacing: 0.5, color: "var(--n-e6e6e6)", background: "var(--n-1a1a1a)", border: "1px solid var(--n-2a2a2a)", borderRadius: 999, padding: "5px 11px" }}>
                  {name}
                </span>
              ))}
            </div>
          </div>
          <div style={{ ...muted, fontSize: 12, marginTop: 8 }}>🧾 After your detail, upload the receipt in Perks → Points for ⭐ points.</div>

          {error && <div role="alert" style={{ ...muted, color: "var(--a-f87171)", marginTop: 10 }}>{error}</div>}
          <button className="action-btn" disabled={busy || !start} onClick={send} style={{ ...bigButton, marginTop: 14, opacity: busy || !start ? 0.6 : 1 }}>
            {busy ? "BOOKING…" : start ? `BOOK ${shortDayLabel(day).toUpperCase()} · ${timeLabelOf(start)}` : "PICK A DAY AND TIME"}
          </button>
          <button className="action-btn" onClick={onClose} style={{ ...quietButton, marginTop: 8 }}>CANCEL</button>
        </>
      )}
    </Sheet>
  );
}

const chip = {
  padding: "8px 12px",
  minHeight: 36,
  background: "var(--n-161616)",
  border: "1px solid var(--n-2a2a2a)",
  borderRadius: 18,
  color: "var(--n-bbbbbb)",
  fontSize: 13,
  fontWeight: 800,
  cursor: "pointer",
  fontFamily: "'Barlow Condensed', sans-serif",
};
const chipOn = { border: "1px solid #0080F0", color: "var(--a-3cabfd)", background: "rgba(0, 128, 240,0.12)" };

const timeLabelOf = (d) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }).format(d);
const WHY = { closed: "unavailable", past: "already passed", too_soon: "too soon to book", too_far: "not open for booking yet", full: "fully booked" };
const navBtn = { width: 36, height: 36, borderRadius: 18, border: "1px solid var(--n-2a2a2a)", background: "var(--n-161616)", color: "var(--n-f0f0f0)", fontSize: 20, fontWeight: 900, cursor: "pointer" };
const dayCell = { minHeight: 40, borderRadius: 10, fontSize: 15, fontWeight: 800, fontFamily: "'Barlow Condensed', sans-serif", padding: 0, lineHeight: 1.1 };
const dayOpen = { background: "rgba(0,128,240,0.12)", border: "1px solid rgba(0,128,240,0.55)", color: "var(--n-f0f0f0)", cursor: "pointer" };
const dayShut = { background: "transparent", border: "1px solid var(--n-1a1a1a)", color: "var(--n-555555)", cursor: "not-allowed" };
const dayOn = { background: "#0080F0", border: "1px solid #0080F0", color: "white" };
const legendDot = { display: "inline-block", width: 10, height: 10, borderRadius: 3, border: "1px solid var(--n-2a2a2a)", marginRight: 5, verticalAlign: -1 };
