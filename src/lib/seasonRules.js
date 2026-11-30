// Seasons (141_seasons.sql): which season a day is in, and the words. No
// network, so it's unit-tested (test/seasons.test.js). The database works
// out the same seasons (season_of); the tests keep them in step.

// Winter Dec–Feb (named for both years), Spring Mar–May, Summer Jun–Aug, Fall Sep–Nov.
export function seasonOf(ymd) {
  const [y, m] = String(ymd).split("-").map(Number);
  const season = m === 12 || m <= 2 ? "winter" : m <= 5 ? "spring" : m <= 8 ? "summer" : "fall";
  const y0 = season === "winter" && m <= 2 ? y - 1 : y;
  const yy = String((y0 + 1) % 100).padStart(2, "0");
  const lastFeb = new Date(Date.UTC(y0 + 1, 2, 0)).getUTCDate();
  const span = { winter: [`${y0}-12-01`, `${y0 + 1}-02-${lastFeb}`], spring: [`${y0}-03-01`, `${y0}-05-31`], summer: [`${y0}-06-01`, `${y0}-08-31`], fall: [`${y0}-09-01`, `${y0}-11-30`] }[season];
  return {
    key: season === "winter" ? `${y0}-${yy}-winter` : `${y0}-${season}`,
    name: season === "winter" ? `Winter ${y0}–${yy}` : `${season[0].toUpperCase()}${season.slice(1)} ${y0}`,
    starts: span[0],
    ends: span[1],
  };
}

const short = (ymd) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

// "Ends Feb 28 · 90 days left" / "Last day!" / "Ended Feb 28"
export function seasonTimeLine(season) {
  if (!season) return "";
  if (season.finished) return `Ended ${short(season.ends)}`;
  const d = Number(season.days_left);
  if (d <= 1) return `Last day! Ends ${short(season.ends)}`;
  return `Ends ${short(season.ends)} · ${d} days left`;
}

// "Prize: A TUNR hat + 150 points" / "Prize: 100 points" / ""
export function prizeLine(season) {
  if (!season) return "";
  const parts = [season.reward_text, Number(season.reward_points) > 0 ? `${season.reward_points} points` : ""].filter(Boolean);
  return parts.length ? `Prize for #1: ${parts.join(" + ")}` : "";
}

// "You're #4 with 6 meets" / "Check in at a meet to get on the board"
export function myLine(me) {
  if (!me) return "Check in at a meet to get on the board.";
  return `You're #${me.rank} with ${me.checkins} meet${me.checkins === 1 ? "" : "s"}.`;
}
