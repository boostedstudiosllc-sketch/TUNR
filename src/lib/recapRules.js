// Meet recaps (147_meet_recaps.sql): words for the recap screen and its
// share card. No database imports, so tests can load it.

// "4 Subarus, 2 Hondas and 1 BMW"
export function makesLine(makes, max = 3) {
  const list = (makes || []).filter((m) => m?.make && m.count > 0);
  if (!list.length) return "";
  const plural = (m) => (m.count === 1 ? m.make : /[sxz]$|ch$|sh$/i.test(m.make) ? `${m.make}es` : `${m.make}s`);
  const parts = list.slice(0, max).map((m) => `${m.count} ${plural(m)}`);
  const rest = list.slice(max).reduce((n, m) => n + m.count, 0);
  if (rest) parts.push(`${rest} more`);
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

// "You're #4 in Winter 2026–27 with 6 meets"
export function standingLine(season) {
  if (!season?.name) return "";
  const n = Number(season.checkins || 0);
  if (!season.rank || !n) return `Check in at meets to get on the ${season.name} leaderboard.`;
  return `You're #${season.rank} in ${season.name} with ${n} meet${n === 1 ? "" : "s"}${season.days_left != null ? ` · ${season.days_left} days left` : ""}`;
}

export const recapDay = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });

// recap:<event>:<YYYY-MM-DD> (from the alert) → { event, day }
export function parseRecapLink(link) {
  const m = String(link || "").match(/^recap:([0-9a-f-]{36})(?::(\d{4}-\d{2}-\d{2}))?$/i);
  return m ? { event: m[1], day: m[2] || null } : null;
}

// The cars that came, same make and model counted together: [["Subaru WRX", 2], …], most first.
export function carsByModel(cars) {
  const counts = new Map();
  for (const c of cars || []) {
    const name = [c?.make, c?.model].filter(Boolean).join(" ") || "Other";
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

// What the share card says.
export function recapShareData(r) {
  return {
    id: `recap-${r.event_id}-${r.day}`,
    event_id: r.event_id,
    title: r.title,
    when: recapDay(r.day),
    checkins: r.checkins,
    makes: makesLine(r.makes),
    standing: r.you_were_there && r.season?.rank ? `#${r.season.rank} this season` : "",
    was_there: r.you_were_there,
    image: r.photos?.[0]?.url || r.flyer_url || null,
  };
}
