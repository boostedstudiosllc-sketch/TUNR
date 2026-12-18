#!/usr/bin/env node
// Checks the meet finder's file (data/found-meets/latest.json) before it's
// committed or loaded: { "found_at": "...", "meets": [ ... ] }. Prints what's
// wrong and exits 1, so a bad file never reaches the database.
//
//   node scripts/check-found-meets.mjs data/found-meets/latest.json
import { readFileSync, existsSync } from "node:fs";

export const KINDS = ["meet", "show", "cruise", "track", "other"];
export const CORRECTION_FIELDS = ["location", "city", "starts_local", "ends_local", "note", "dismiss", "flyer_url", "flag", "confirmed"];
const LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

// Flyer pictures TUNR keeps itself are files in public/flyers, served at
// this address; the check makes sure each one is really there.
export const FLYER_BASE = "https://tunr-gules.vercel.app/flyers/";
const FLYER_FILE = /^https:\/\/tunr-gules\.vercel\.app\/flyers\/[a-z0-9-]+\.jpg$/;

function flyerProblem(url, at, hasFlyer) {
  if (typeof url !== "string" || !/^https:\/\//.test(url) || url.length > 500) return `${at}: flyer_url must be an https link.`;
  if (url.startsWith(FLYER_BASE)) {
    if (!FLYER_FILE.test(url)) return `${at}: a TUNR flyer must look like ${FLYER_BASE}some-name.jpg.`;
    if (hasFlyer && !hasFlyer(url.slice(FLYER_BASE.length))) return `${at}: flyer ${url.slice(FLYER_BASE.length)} isn't in public/flyers.`;
  }
  return null;
}

// → a list of problems (empty when the file is fine). hasFlyer(name) says
// whether public/flyers/<name> exists (left out: not checked).
export function checkFoundMeets(data, { hasFlyer } = {}) {
  const problems = [];
  if (!data || typeof data !== "object" || !Array.isArray(data.meets)) return ["The file needs a \"meets\" list."];
  if (data.meets.length > 300) problems.push("More than 300 meets in one file.");
  data.meets.forEach((m, i) => {
    const at = `Meet ${i + 1} (${m?.title || "no title"})`;
    if (!m || typeof m !== "object") return problems.push(`${at}: not an object.`);
    if (typeof m.title !== "string" || m.title.trim().length < 3 || m.title.length > 120) problems.push(`${at}: title must be 3–120 characters.`);
    if (!LOCAL.test(m.starts_local || "")) problems.push(`${at}: starts_local must look like 2026-12-05T18:00.`);
    if (m.ends_local && !LOCAL.test(m.ends_local)) problems.push(`${at}: ends_local must look like 2026-12-05T21:00.`);
    if (typeof m.location !== "string" || m.location.trim().length < 3) problems.push(`${at}: needs a location.`);
    if (!/^https:\/\//.test(m.source_url || "")) problems.push(`${at}: source_url must be an https link.`);
    if (m.kind && !KINDS.includes(m.kind)) problems.push(`${at}: kind must be one of ${KINDS.join(", ")}.`);
    if (m.instagram && !/^@?[A-Za-z0-9._]{1,30}$/.test(m.instagram)) problems.push(`${at}: instagram must be a handle like @ga.meets.`);
    if (m.flyer_url !== undefined && m.flyer_url !== null) {
      const fp = flyerProblem(m.flyer_url, at, hasFlyer);
      if (fp) problems.push(fp);
    }
    if (m.flag !== undefined && (typeof m.flag !== "string" || !m.flag.trim() || m.flag.length > 300)) problems.push(`${at}: flag must be the reason, under 300 characters.`);
    if (m.unverified !== undefined && typeof m.unverified !== "boolean") problems.push(`${at}: unverified must be true or false.`);
    if (m.details && m.details.length > 600) problems.push(`${at}: details must be under 600 characters.`);
  });
  // Optional fixes to meets already waiting in the queue, applied after the
  // load with correct_found_meet() (156): { title, starts_local, fields }.
  if (data.corrections !== undefined) {
    if (!Array.isArray(data.corrections)) problems.push('"corrections" must be a list.');
    else {
      if (data.corrections.length > 100) problems.push("More than 100 corrections in one file.");
      data.corrections.forEach((c, i) => {
        const at = `Correction ${i + 1} (${c?.title || "no title"})`;
        if (typeof c?.title !== "string" || c.title.trim().length < 3) problems.push(`${at}: needs the queued meet's title.`);
        if (!LOCAL.test(c?.starts_local || "")) problems.push(`${at}: starts_local must look like 2026-12-05T18:00.`);
        const f = c?.fields;
        const keys = f && typeof f === "object" && !Array.isArray(f) ? Object.keys(f) : null;
        if (!keys || !keys.length) problems.push(`${at}: needs "fields" (location, city, starts_local, ends_local, note, dismiss, flyer_url, flag or confirmed).`);
        else {
          const bad = keys.filter((k) => !CORRECTION_FIELDS.includes(k));
          if (bad.length) problems.push(`${at}: unknown field ${bad.join(", ")}.`);
          if (f.ends_local && !LOCAL.test(f.ends_local)) problems.push(`${at}: ends_local must look like 2026-12-05T21:00.`);
          if (f.starts_local !== undefined && !LOCAL.test(f.starts_local)) problems.push(`${at}: the new starts_local must look like 2026-12-05T18:00.`);
          if (f.flyer_url !== undefined) {
            const fp = flyerProblem(f.flyer_url, at, hasFlyer);
            if (fp) problems.push(fp);
          }
          if (f.flag !== undefined && (typeof f.flag !== "string" || !f.flag.trim() || f.flag.length > 300)) problems.push(`${at}: flag must be the reason, under 300 characters.`);
          if (f.confirmed !== undefined && typeof f.confirmed !== "boolean") problems.push(`${at}: confirmed must be true or false.`);
          if (f.flag !== undefined && f.confirmed) problems.push(`${at}: can't flag and confirm at once.`);
          if (f.dismiss !== undefined && typeof f.dismiss !== "boolean") problems.push(`${at}: dismiss must be true or false.`);
          for (const k of ["location", "city", "note"]) if (f[k] !== undefined && (typeof f[k] !== "string" || f[k].length > 400)) problems.push(`${at}: ${k} must be text under 400 characters.`);
        }
      });
    }
  }
  return problems;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  const file = process.argv[2] || "data/found-meets/latest.json";
  let data;
  try {
    data = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    console.error(`Couldn't read ${file}: ${e.message}`);
    process.exit(1);
  }
  const flyers = new URL("../public/flyers/", import.meta.url);
  const problems = checkFoundMeets(data, { hasFlyer: (name) => existsSync(new URL(name, flyers)) });
  if (problems.length) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
  console.log(`${file}: ${data.meets.length} meets${data.corrections?.length ? ` and ${data.corrections.length} corrections` : ""}, all fine.`);
}
