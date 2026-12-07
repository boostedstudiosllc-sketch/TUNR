// Last Light on the server: today's question, reading a typed answer, and
// the answer lists. Rules and miles: src/lib/lastLightRules.js.

import { createHash } from "node:crypto";
import { QUESTIONS } from "./lastLightQuestions.js";
import { milesFor } from "../../src/lib/lastLightRules.js";

// "Mercedes-Benz" → "mercedesbenz", "Citroën" → "citroen", "Lynk & Co" → "lynkandco".
export function norm(s) {
  return String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]/g, "");
}

const slug = (s) => norm(s).slice(0, 40);

// Each question ready to check against: { id, q, hint, strip, answers, lookup }.
function build(raw) {
  const answers = [];
  const lookup = new Map(); // spelling → answer
  raw.tiers.forEach((line, i) => {
    for (const entry of line.split("|")) {
      const [name, ...aka] = entry.split("=").map((s) => s.trim());
      const a = { key: slug(name), name, tier: i + 1, miles: milesFor(i + 1), spellings: [...new Set([name, ...aka].map(norm))] };
      answers.push(a);
      for (const s of a.spellings) if (!lookup.has(s)) lookup.set(s, a);
    }
  });
  return { id: raw.id, q: raw.q, hint: raw.hint, strip: (raw.strip || []).map(norm), answers, lookup };
}

export const BANK = QUESTIONS.map(build);
export const questionById = (id) => BANK.find((q) => q.id === id) || null;

// The same question for everyone on a given Atlanta day ("2026-12-07"),
// going through the whole bank in a mixed order before any repeats.
const ORDER = [...BANK].sort((a, b) => hash(a.id).localeCompare(hash(b.id)));
function hash(s) {
  return createHash("sha1").update(`last-light:${s}`).digest("hex");
}
export function questionFor(day) {
  const days = Math.floor(Date.parse(`${day}T12:00:00Z`) / 86400000);
  return ORDER[((days % ORDER.length) + ORDER.length) % ORDER.length];
}

// Edit distance, for small typos.
function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length];
}
const digits = (s) => s.replace(/[^0-9]/g, "");

// Which answer a typed guess is, or null. Exact spellings first; then a
// typo or two in longer words, never a different number ("944" isn't "924",
// "RB25" isn't "RB26"), and never when two answers are equally close.
export function matchAnswer(question, text) {
  const full = norm(text).slice(0, 60);
  if (!full) return null;
  const forms = [full];
  for (const p of question.strip) if (full.startsWith(p) && full.length > p.length) forms.push(full.slice(p.length));
  for (const f of forms) if (question.lookup.has(f)) return question.lookup.get(f);
  let best = null;
  let bestD = Infinity;
  let tie = false;
  for (const f of forms) {
    if (f.length < 5) continue;
    const allowed = f.length >= 9 ? 2 : 1;
    for (const [s, a] of question.lookup) {
      if (s.length < 5 || Math.abs(s.length - f.length) > allowed || digits(s) !== digits(f)) continue;
      const d = distance(f, s);
      if (d > allowed) continue;
      if (d < bestD) {
        best = a;
        bestD = d;
        tie = false;
      } else if (d === bestD && a !== best) tie = true;
    }
  }
  return best && !tie ? best : null;
}

// An answer as the phone sees it.
export const shown = (a) => ({ key: a.key, name: a.name, tier: a.tier, miles: a.miles });
// A question as the phone sees it (no answers).
export const asked = (q) => ({ id: q.id, q: q.q, hint: q.hint, count: q.answers.length });

// The rarest answers someone didn't give, for the end of a drive: half
// Unicorns, half Deep cuts, a different mix each day (`seed`).
export function rarestMissed(question, givenKeys, n = 6, seed = question.id) {
  const given = new Set(givenKeys);
  const left = question.answers.filter((a) => !given.has(a.key));
  const mixed = (tier) => left.filter((a) => a.tier === tier).sort((a, b) => hash(seed + a.key).localeCompare(hash(seed + b.key)));
  const picks = [...mixed(5).slice(0, Math.ceil(n / 2)), ...mixed(4).slice(0, Math.floor(n / 2))];
  for (const a of [...mixed(5), ...mixed(4), ...mixed(3)]) if (picks.length < n && !picks.includes(a)) picks.push(a);
  return picks.sort((a, b) => b.tier - a.tier).map(shown);
}
