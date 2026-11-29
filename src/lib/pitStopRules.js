// The Daily Pit Stop's week row (PitStop.jsx), pure so it's tested in
// test/pitStop.test.js. The points and streak rules are in
// 117_daily_pit_stop.sql.

// Seven dots for this run of seven: which are done, which is today, and the
// bonus on the 7th. streak = days in a row so far (today included if done).
export function weekDots(streak, todayDone) {
  const s = Math.max(0, streak | 0);
  // The day number today is (or will be, once claimed).
  const today = todayDone ? s : s + 1;
  const start = Math.floor((today - 1) / 7) * 7; // days before this run of 7
  return Array.from({ length: 7 }, (_, i) => {
    const day = start + i + 1;
    return { day, done: day < today || (todayDone && day === today), today: day === today, bonus: day % 7 === 0 };
  });
}

// "3 more days to the bonus", "Bonus today!", or "".
export function bonusLine(streak, todayDone, bonus) {
  if (!bonus) return "";
  const today = todayDone ? streak : streak + 1;
  const left = (7 - (today % 7)) % 7;
  if (left === 0) return todayDone ? `Bonus earned: +${bonus} today` : `Bonus today: +${bonus} on top`;
  return `${left} more day${left === 1 ? "" : "s"} to the +${bonus} bonus`;
}

// Streak restores (121, 138): what the Pit Stop card says.
const day = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });
const everyText = (days) => (days === 30 ? "once a month" : days === 7 ? "once a week" : `once every ${days} days`);

// The rules, in one line each, for the restore box.
export function restoreRules(status) {
  const rules = [];
  const freeEvery = everyText(status?.restore_days || 30);
  const freeReady = status?.free_ready ?? status?.can_restore;
  const freeAt = status?.free_at ?? status?.restore_at;
  if (status?.member) {
    rules.push(`TUNR+: 1 free restore ${freeEvery}${freeReady ? ", ready now" : freeAt ? `, back ${day(freeAt)}` : ""}.`);
  } else {
    rules.push(`TUNR+ members get 1 free restore ${freeEvery}.`);
  }
  if (status?.points_cost > 0) {
    rules.push(`Anyone: ${status.points_cost} points, ${everyText(status.points_days || 7)}${status.points_at ? `, next ${day(status.points_at)}` : ""}.`);
  }
  rules.push("Works for a streak that ended in the last 7 days.");
  return rules;
}

// When a streak ended. → null, or
// { text, free: bool, points: { cost, balance, enough } | null, rules, join: bool }
export function restoreOffer(status) {
  if (!status?.lost_streak || status.today_done || status.streak) return null;
  const n = status.lost_streak;
  const free = Boolean(status.member && (status.free_ready ?? status.can_restore));
  const cost = Number(status.points_cost) || 0;
  const points = cost > 0 && status.points_ready !== false ? { cost, balance: Number(status.balance) || 0, enough: (Number(status.balance) || 0) >= cost } : null;
  let text;
  if (free || points) text = `Your ${n}-day streak ended. You can bring it back:`;
  else if (status.member && (status.free_at ?? status.restore_at)) text = `Your ${n}-day streak ended. Your next free TUNR+ restore is ${day(status.free_at ?? status.restore_at)}.`;
  else text = `Your ${n}-day streak ended. TUNR+ members can bring it back ${everyText(status.restore_days || 30)}.`;
  return { text, free, points, rules: restoreRules(status), join: !status.member };
}

// While a streak is going: the safety net you have. → "" or a line.
export function protectionLine(status) {
  if (!status || (status.streak || 0) < 2 || status.lost_streak) return "";
  if (status.member) {
    if (status.free_ready) return "💜 Streak protected: your free TUNR+ restore is ready if you miss a day.";
    if (status.free_at) return `💜 Free restore used. The next one is back ${day(status.free_at)}${status.points_cost > 0 ? `; you can still restore with ${status.points_cost} points` : ""}.`;
    return "";
  }
  return status.points_cost > 0 ? `Miss a day? Bring your streak back for ${status.points_cost} points, or free with TUNR+.` : "";
}

// After a restore. r: { paid, balance, free_at }
export function restoredLine(r) {
  if (!r) return "";
  if (r.paid > 0) return `💜 Streak restored for ${r.paid} points (${r.balance} left). Claim today to keep it going.`;
  return `💜 Streak restored with your free TUNR+ restore${r.free_at ? `. The next free one is ${day(r.free_at)}` : ""}. Claim today to keep it going.`;
}

// A restore that didn't go through, in plain words.
const RESTORE_ERRORS = {
  not_member: "The free restore is for TUNR+ members. You can restore with points instead.",
  nothing_to_restore: "There's no recent streak to bring back (it has to have ended in the last 7 days).",
  off: "Streak restores are switched off right now.",
  not_signed_in: "Sign in to restore your streak.",
};
export function restoreError(data) {
  if (data?.status === "too_soon") {
    if (data.points_at) return `You've restored with points this week. The next one opens ${day(data.points_at)}.`;
    if (data.free_at) return `You've used your free restore. The next one is ${day(data.free_at)}.`;
  }
  if (data?.status === "not_enough") return `That takes ${data.cost} points and you have ${data.balance}.`;
  return RESTORE_ERRORS[data?.status] || `Couldn't restore your streak. (${String(data?.status || "no answer").replace(/_/g, " ")})`;
}

