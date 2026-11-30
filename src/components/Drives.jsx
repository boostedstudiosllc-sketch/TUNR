import { useEffect, useState } from "react";
import { loadDrives, loadDrive, loadAllRoutes, loadDriveStats, loadMilesBoard, deleteDrive, renameDrive } from "../lib/drives.js";
import { loadVehicles } from "../lib/store.js";
import { milesText, durationText, whenText, funFacts, pointAlong, trimEnds, routeMetres } from "../lib/driveRules.js";
import { failWith } from "../lib/toast.js";
import DriveMap, { RouteThumb } from "./DriveMap.jsx";
import DriveRecorder from "./DriveRecorder.jsx";
import ShareSheet from "./ShareSheet.jsx";
import LoadError from "./LoadError.jsx";
import Sheet, { sheetTitle, muted, label, bigButton, quietButton, Chip } from "./Sheet.jsx";

// Profile → Drives (139): record a drive, your miles and hours, a map of
// every drive, the miles leaderboard, and each drive's route and replay.
// Speed is never shown or kept.
const carName = (c) => (c ? [c.year, c.make, c.model].filter(Boolean).join(" ") || c.nickname || "Car" : "");

export default function Drives({ user, onToast }) {
  const [drives, setDrives] = useState(null);
  const [stats, setStats] = useState(null);
  const [cars, setCars] = useState([]);
  const [routes, setRoutes] = useState(null);
  const [error, setError] = useState("");
  const [recording, setRecording] = useState(false);
  const [open, setOpen] = useState(null); // drive id
  const [sharing, setSharing] = useState(false);

  function refresh() {
    setError("");
    return Promise.all([loadDrives(), loadDriveStats()])
      .then(([d, s]) => {
        setDrives(d);
        setStats(s);
        if (d.length) loadAllRoutes().then(setRoutes).catch(failWith("Couldn't load the map of your drives."));
        else setRoutes([]);
      })
      .catch((e) => setError(e.message));
  }
  useEffect(() => {
    refresh();
    loadVehicles(user.id).then(setCars).catch(failWith("Couldn't load your garage."));
  }, [user.id]);

  const carOf = (id) => cars.find((c) => c.id === id);
  const facts = stats ? funFacts(Number(stats.miles) || 0, Number(stats.hours) || 0) : [];

  return (
    <div style={{ padding: "4px 0 20px" }}>
      <button onClick={() => setRecording(true)} style={{ ...bigButton, background: "#22C55E", color: "#0B0D10", fontSize: 16 }}>
        ● RECORD A DRIVE
      </button>
      <div style={{ ...muted, fontSize: 12, marginTop: 6 }}>Records your route, miles and time while TUNR is open. Only you see your routes.</div>
      <LoadError message={error} onRetry={refresh} />

      {stats && Number(stats.drives) > 0 && (
        <div style={{ marginTop: 16, background: "var(--n-141414)", border: "1px solid var(--n-222222)", borderRadius: 14, padding: "14px 14px 12px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <div style={label}>ALL TIME</div>
            <button onClick={() => setSharing(true)} style={{ background: "none", border: "none", color: "var(--a-3cabfd)", fontWeight: 800, cursor: "pointer", fontFamily: "'Barlow Condensed', sans-serif", letterSpacing: 1 }}>
              ↗ SHARE
            </button>
          </div>
          <div style={{ fontSize: 40, fontWeight: 900, lineHeight: 1.05 }}>
            {Number(stats.miles).toLocaleString("en-US")} <span style={{ fontSize: 20, color: "var(--n-888888)" }}>mi</span>
          </div>
          <div style={{ ...muted, fontSize: 13 }}>
            {stats.hours} hours · {stats.drives} drive{Number(stats.drives) === 1 ? "" : "s"} · {stats.month_miles} mi this month
          </div>
          {facts.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
              {facts.map((f) => (
                <span key={f} style={{ padding: "5px 10px", borderRadius: 999, background: "rgba(60,171,253,0.12)", border: "1px solid rgba(60,171,253,0.35)", fontSize: 12.5, fontWeight: 700, fontFamily: "'Barlow', sans-serif" }}>
                  {f}
                </span>
              ))}
            </div>
          )}
          {stats.longest && (
            <button onClick={() => setOpen(stats.longest.id)} style={{ ...quietButton, marginTop: 10, padding: "9px 12px", fontSize: 13, textAlign: "left" }}>
              🏆 Longest drive: {stats.longest.miles} mi ›
            </button>
          )}
          {(stats.by_car || []).length > 0 && (
            <div style={{ marginTop: 10 }}>
              <div style={label}>MILES PER CAR</div>
              {stats.by_car.map((c) => (
                <div key={c.vehicle_id || "none"} style={{ display: "flex", justifyContent: "space-between", fontSize: 14, fontFamily: "'Barlow', sans-serif", padding: "3px 0" }}>
                  <span>{c.car}</span>
                  <span style={{ fontWeight: 800 }}>{c.miles} mi</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {routes && routes.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <div style={label}>EVERY DRIVE</div>
          <DriveMap routes={routes} many height={230} />
        </div>
      )}

      <MilesBoard user={user} />

      <div style={{ ...label, marginTop: 18 }}>YOUR DRIVES</div>
      {drives === null && !error && <div style={muted}>Loading…</div>}
      {drives && drives.length === 0 && <div style={{ ...muted, marginTop: 4 }}>No drives yet. Tap RECORD A DRIVE before you head out.</div>}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {(drives || []).map((d) => (
          <button key={d.id} onClick={() => setOpen(d.id)} style={{ display: "flex", gap: 12, alignItems: "center", textAlign: "left", background: "var(--n-141414)", border: "1px solid var(--n-222222)", borderRadius: 12, padding: "10px 12px", color: "var(--n-f0f0f0)", cursor: "pointer" }}>
            <span style={{ color: "var(--a-3cabfd)", flexShrink: 0 }}>
              <RouteThumb route={d.preview} />
            </span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: "block", fontSize: 15, fontWeight: 800 }}>{d.title || whenText(d.started_at, d.ended_at).split(" · ")[0]}</span>
              <span style={{ display: "block", ...muted, fontSize: 12.5 }}>{whenText(d.started_at, d.ended_at)}</span>
              <span style={{ display: "block", ...muted, fontSize: 12.5 }}>
                {milesText(d.distance_m)} · {durationText(Date.parse(d.ended_at) - Date.parse(d.started_at))}
                {carOf(d.vehicle_id) ? ` · ${carName(carOf(d.vehicle_id))}` : ""}
              </span>
            </span>
          </button>
        ))}
      </div>

      {recording && (
        <DriveRecorder
          userId={user.id}
          cars={cars}
          onClose={() => setRecording(false)}
          onSaved={(r) => {
            setRecording(false);
            onToast(`🛣️ Drive saved: ${milesText(r.distance_m)}`);
            refresh();
          }}
        />
      )}
      {open && (
        <DriveDetail
          id={open}
          cars={cars}
          onClose={() => setOpen(null)}
          onToast={onToast}
          onChanged={() => {
            setOpen(null);
            refresh();
          }}
        />
      )}
      {sharing && stats && (
        <ShareSheet
          kind="drives"
          title="Share your driving"
          data={{ id: "drives", miles: Number(stats.miles).toLocaleString("en-US"), hours: stats.hours, drives: stats.drives, facts, cars: (stats.by_car || []).map((c) => `${c.car}: ${c.miles} mi`) }}
          onClose={() => setSharing(false)}
          onToast={onToast}
        />
      )}
    </div>
  );
}

function DriveDetail({ id, cars, onClose, onToast, onChanged }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState("");
  const [t, setT] = useState(null); // replay position, 0–1
  const [sharing, setSharing] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    loadDrive(id)
      .then(setD)
      .catch((e) => setError(e.message));
  }, [id]);

  // The replay: the car runs the route at an even pace (no speeds are kept).
  function replay() {
    const start = performance.now();
    const length = Math.min(14000, Math.max(5000, routeMetres(d.route) / 3)); // 5–14 seconds
    const step = (now) => {
      const f = (now - start) / length;
      setT(Math.min(1, f));
      if (f < 1) requestAnimationFrame(step);
      else setTimeout(() => setT(null), 1200);
    };
    requestAnimationFrame(step);
  }

  async function act(fn, done) {
    setBusy(true);
    try {
      await fn();
      if (done) onToast(done);
      onChanged();
    } catch (e) {
      onToast(e.message);
      setBusy(false);
    }
  }

  const car = d ? cars.find((c) => c.id === d.vehicle_id) : null;
  const at = d && t != null ? pointAlong(d.route, t) : null;
  return (
    <Sheet onClose={onClose} label="Drive" zIndex={330}>
      <LoadError message={error} />
      {!d && !error && <div style={muted}>Loading…</div>}
      {d && (
        <>
          <div style={sheetTitle}>{d.title || "A DRIVE"}</div>
          <div style={{ ...muted, fontSize: 13 }}>{whenText(d.started_at, d.ended_at)}</div>
          <div style={{ marginTop: 10 }}>
            <DriveMap routes={[d.route]} height={260} car={at ? { ...at, color: car?.game_color, body: car?.game_body } : null} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginTop: 10 }}>
            {[
              ["MILES", milesText(d.distance_m).replace(" mi", "")],
              ["TIME", durationText(Date.parse(d.ended_at) - Date.parse(d.started_at))],
              ["CAR", car ? car.make || "Car" : "—"],
            ].map(([k, v]) => (
              <div key={k} style={{ background: "var(--n-141414)", border: "1px solid var(--n-222222)", borderRadius: 10, padding: "8px 10px" }}>
                <div style={{ ...label, marginBottom: 2 }}>{k}</div>
                <div style={{ fontSize: 19, fontWeight: 900, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{v}</div>
              </div>
            ))}
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
            <button disabled={t != null} onClick={replay} style={{ ...bigButton, flex: 1, marginTop: 0 }}>
              {t != null ? "REPLAYING…" : "▶ REPLAY"}
            </button>
            <button onClick={() => setSharing(true)} style={{ ...quietButton, flex: 1, marginTop: 0 }}>
              ↗ SHARE
            </button>
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <button
              disabled={busy}
              onClick={() => {
                const name = window.prompt("Name this drive", d.title || "");
                if (name !== null) act(() => renameDrive(d.id, name), "Renamed");
              }}
              style={{ ...quietButton, flex: 1, marginTop: 0, padding: "10px 0", fontSize: 13 }}
            >
              ✎ RENAME
            </button>
            <button disabled={busy} onClick={() => window.confirm("Delete this drive? Its miles come off your totals.") && act(() => deleteDrive(d.id), "Drive deleted")} style={{ ...quietButton, flex: 1, marginTop: 0, padding: "10px 0", fontSize: 13, color: "var(--a-f87171)" }}>
              DELETE
            </button>
          </div>
          <div style={{ ...muted, fontSize: 11.5, marginTop: 8 }}>Shared pictures leave out the start and end of the route, so they don't show where you live or work.</div>
          {sharing && (
            <ShareSheet
              kind="drive"
              title="Share this drive"
              data={{ id: d.id, title: d.title, when: whenText(d.started_at, d.ended_at), miles: milesText(d.distance_m), car: carName(car), route: trimEnds(d.route) }}
              onClose={() => setSharing(false)}
              onToast={onToast}
            />
          )}
        </>
      )}
    </Sheet>
  );
}

function MilesBoard({ user }) {
  const [period, setPeriod] = useState("month");
  const [board, setBoard] = useState(null);
  const [error, setError] = useState("");
  const load = () => {
    setError("");
    return loadMilesBoard(period)
      .then(setBoard)
      .catch((e) => setError(e.message));
  };
  useEffect(() => {
    load();
  }, [period]);
  const rows = board?.rows || [];
  return (
    <div style={{ marginTop: 18 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={label}>MILES LEADERBOARD</div>
        <div style={{ display: "flex", gap: 6 }}>
          <Chip active={period === "month"} onClick={() => setPeriod("month")}>
            THIS MONTH
          </Chip>
          <Chip active={period === "all"} onClick={() => setPeriod("all")}>
            ALL TIME
          </Chip>
        </div>
      </div>
      <LoadError message={error} onRetry={load} />
      {board && rows.length === 0 && <div style={{ ...muted, marginTop: 6 }}>Nobody's recorded a drive {period === "month" ? "this month" : "yet"}. Be the first.</div>}
      <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 4 }}>
        {rows.slice(0, 10).map((r) => (
          <div key={r.user_id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", borderRadius: 10, background: r.user_id === user.id ? "rgba(60,171,253,0.12)" : "var(--n-141414)", border: "1px solid var(--n-222222)", fontFamily: "'Barlow', sans-serif" }}>
            <span style={{ width: 26, fontWeight: 900, fontFamily: "'Barlow Condensed', sans-serif", fontSize: 17, color: r.rank <= 3 ? "var(--a-fbbf24)" : "var(--n-888888)" }}>{r.rank}</span>
            <span style={{ flex: 1, fontWeight: 700 }}>@{r.username || "driver"}</span>
            <span style={{ fontWeight: 900 }}>{Number(r.miles).toLocaleString("en-US")} mi</span>
          </div>
        ))}
      </div>
      {board?.me && !rows.slice(0, 10).some((r) => r.user_id === user.id) && <div style={{ ...muted, marginTop: 6 }}>You: #{board.me.rank} · {board.me.miles} mi</div>}
      <div style={{ ...muted, fontSize: 11.5, marginTop: 6 }}>Ranked by miles recorded; a drive counts a few hours after it ends. Turn off "Show me on leaderboards" in Settings to hide. No speeds, ever.</div>
    </div>
  );
}
