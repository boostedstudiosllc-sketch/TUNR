// Car spotter (157): what car is in these photos (1-3), with Google Gemini.
// When it isn't sure, it says which one view would settle it. Photos come
// inline from the phone and are never stored. Plates are never read: the
// model only says WHERE they are, so the phone can blur them before a member
// saves a photo to their garage.

import { toGeminiSchema, DEFAULT_MODEL, FALLBACK_MODELS } from "./gemini.js";

export const VIEWS = ["none", "front", "rear", "side", "front_three_quarter", "rear_three_quarter", "badge", "wheels", "interior", "engine"];

const SCHEMA = {
  type: "object",
  properties: {
    is_car: { type: "boolean", description: "True if the photos show a car, truck, SUV or motorcycle clearly enough to identify." },
    make: { anyOf: [{ type: "string" }, { type: "null" }], description: "Manufacturer, e.g. Subaru. Null if unknown." },
    model: { anyOf: [{ type: "string" }, { type: "null" }], description: "Model, e.g. WRX STI. Null if unknown." },
    generation: { anyOf: [{ type: "string" }, { type: "null" }], description: "Generation or chassis code with its years, e.g. 'VA (2015-2021)'." },
    year_from: { anyOf: [{ type: "integer" }, { type: "null" }], description: "Earliest model year that matches." },
    year_to: { anyOf: [{ type: "integer" }, { type: "null" }], description: "Latest model year that matches." },
    trim: { anyOf: [{ type: "string" }, { type: "null" }], description: "Trim or variant if visible (badges, wheels, wing), else null." },
    body: { anyOf: [{ type: "string" }, { type: "null" }], description: "Body style: sedan, coupe, hatchback, wagon, SUV, truck, convertible, van, motorcycle." },
    confidence: { type: "integer", description: "0-100: how sure you are of make, model AND generation together." },
    clues: { type: "string", description: "One short sentence: what in the photos gave it away (grille, lights, badges, wheels, body lines). Under 160 characters." },
    modified: { anyOf: [{ type: "string" }, { type: "null" }], description: "Visible aftermarket changes (wheels, wing, wrap, stance), short, or null." },
    alternatives: {
      type: "array",
      description: "Up to 3 other cars it could be, most likely first; empty when confident.",
      items: { type: "object", properties: { make: { type: "string" }, model: { type: "string" }, years: { type: "string" } }, required: ["make", "model", "years"] },
    },
    next_view: { type: "string", enum: VIEWS, description: "The ONE extra photo that would most help. 'none' if confidence is 85 or more, or nothing would help." },
    next_view_reason: { type: "string", description: "Why that view helps, e.g. 'The taillights and badges separate the WRX from the STI'. Empty if none." },
    plates: {
      type: "array",
      description: "Every license plate visible in any photo (front, back, dealer or vanity plates, even partly hidden), as a box so the app can blur it. Never the characters. Empty if none.",
      items: {
        type: "object",
        properties: {
          photo: { type: "integer", description: "Which photo it is in: 1 for the first, 2 for the second, 3 for the third." },
          box: { type: "array", items: { type: "integer" }, description: "[ymin, xmin, ymax, xmax], each scaled 0-1000 to that photo's height and width." },
        },
        required: ["photo", "box"],
      },
    },
  },
  required: ["is_car", "make", "model", "generation", "year_from", "year_to", "trim", "body", "confidence", "clues", "modified", "alternatives", "next_view", "next_view_reason", "plates"],
};

const SYSTEM = `You identify cars from photos for TUNR, a car-meet app. Car enthusiasts use it at meets and on the street.
- Name the make, model and generation (chassis code and years) as precisely as the photos allow. Include the trim only when something visible shows it (badges, wheels, aero, exhaust).
- Several photos are of the SAME car from different angles: combine them.
- Be honest about confidence. Facelifts, rebadges and look-alikes (e.g. GR86/BRZ, WRX/STI, 370Z/G37) need the clues that separate them.
- If you are under 85% sure, pick the ONE extra view that would best settle it and say why. Don't ask for a view that's already in the photos.
- Note visible modifications briefly; a modified car is still identified by its base car.
- Never read out, transcribe or mention license plates, VINs, people or locations. Ignore people in the photos.
- Do list WHERE every license plate is (plates: a box per plate, 0-1000 scale) so the app can blur it. Include small, angled and background-car plates. Never the characters.
- If the photos don't show a vehicle, or it's too blurry, dark or cropped to tell, set is_car false (or confidence low) and ask for the view that would work.`;

const clampYear = (y) => (Number.isInteger(y) && y >= 1886 && y <= new Date().getFullYear() + 2 ? y : null);
// Plates and VINs never reach the screen, even when the photo itself tells
// the model to read them out: a field that mentions one, or holds a 17-character
// VIN, is dropped whole.
const PRIVATE = /\b(plates?|tags?|licen[cs]e|registration|reg(istration)?\.? ?(no|number)|vins?)\b|\b(?=[A-HJ-NPR-Z0-9]*\d)[A-HJ-NPR-Z0-9]{17}\b/i;
const text = (s, n) => {
  if (typeof s !== "string" || !s.trim()) return null;
  const t = s.trim().replace(/\s+/g, " ");
  const cut = t.slice(0, n);
  // Checked after cutting too: cutting an 18-character code to fit can leave a VIN-shaped one.
  return PRIVATE.test(t) || PRIVATE.test(cut) ? null : cut;
};

// The plate boxes, made safe: [{ photo (1-3), box: [ymin, xmin, ymax, xmax] 0-1000 }].
// A box that's backwards is turned round; one that's empty, off the photo or
// most of the photo (that's not a plate) is dropped. At most 8 per photo.
export const MAX_PLATES_PER_PHOTO = 8;
export function normalizePlates(list, photos = 1) {
  const out = [];
  const per = {};
  for (const p of Array.isArray(list) ? list : []) {
    const photo = Number(p?.photo);
    if (!Number.isInteger(photo) || photo < 1 || photo > photos) continue;
    const b = Array.isArray(p?.box) ? p.box.map(Number) : [];
    if (b.length !== 4 || !b.every(Number.isFinite)) continue;
    const c = b.map((v) => Math.max(0, Math.min(1000, Math.round(v))));
    const [y0, y1] = c[0] <= c[2] ? [c[0], c[2]] : [c[2], c[0]];
    const [x0, x1] = c[1] <= c[3] ? [c[1], c[3]] : [c[3], c[1]];
    if (y1 - y0 < 2 || x1 - x0 < 2) continue;
    if ((y1 - y0) * (x1 - x0) > 400 * 1000) continue; // over 40% of the photo
    if ((per[photo] = (per[photo] || 0) + 1) > MAX_PLATES_PER_PHOTO) continue;
    out.push({ photo, box: [y0, x0, y1, x1] });
  }
  return out;
}

// Whatever the model said, made safe and consistent for the app.
// photos: how many photos were checked (for the plate boxes).
export function normalizeCarId(p, photos = 1) {
  const confidence = Math.max(0, Math.min(100, Math.round(Number(p?.confidence) || 0)));
  let yearFrom = clampYear(p?.year_from);
  let yearTo = clampYear(p?.year_to);
  if (yearFrom && yearTo && yearTo < yearFrom) [yearFrom, yearTo] = [yearTo, yearFrom];
  const isCar = Boolean(p?.is_car) && Boolean(text(p?.make, 40));
  const nextView = VIEWS.includes(p?.next_view) ? p.next_view : "none";
  return {
    is_car: isCar,
    make: isCar ? text(p.make, 40) : null,
    model: isCar ? text(p.model, 60) : null,
    generation: isCar ? text(p.generation, 60) : null,
    year_from: isCar ? yearFrom : null,
    year_to: isCar ? yearTo : null,
    trim: isCar ? text(p.trim, 60) : null,
    body: isCar ? text(p.body, 30) : null,
    confidence: isCar ? confidence : 0,
    clues: text(p?.clues, 200),
    modified: isCar ? text(p.modified, 160) : null,
    alternatives: (Array.isArray(p?.alternatives) ? p.alternatives : [])
      .filter((a) => text(a?.make, 40) && text(a?.model, 60) && (!a.years || text(a.years, 30)))
      .slice(0, 3)
      .map((a) => ({ make: text(a.make, 40), model: text(a.model, 60), years: text(a.years, 30) || "" })),
    // Confident, or no better photo exists: don't ask for one.
    next_view: isCar && confidence >= 85 ? "none" : !isCar && nextView === "none" ? "side" : nextView,
    next_view_reason: text(p?.next_view_reason, 200),
    plates: normalizePlates(p?.plates, photos),
  };
}

// images: [{ mime, data (base64) }]. → { result } or { error: "busy" | "bad_key" | "no_model" | "unreadable" | "ai_failed", detail }
export async function identifyCarWithGemini({ apiKey, model = DEFAULT_MODEL, images, fetchImpl = fetch }) {
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: SYSTEM }] },
    contents: [
      {
        role: "user",
        parts: [
          ...images.map((i) => ({ inlineData: { mimeType: i.mime, data: i.data } })),
          { text: images.length > 1 ? `These ${images.length} photos are the same car from different angles. What car is it?` : "What car is this?" },
        ],
      },
    ],
    generationConfig: { responseMimeType: "application/json", responseSchema: toGeminiSchema(SCHEMA), temperature: 0 },
  });
  let res;
  for (const name of [model, ...FALLBACK_MODELS.filter((m) => m !== model)]) {
    res = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(name)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body,
      signal: AbortSignal.timeout(25000),
    }).catch((e) => ({ ok: false, status: 504, text: async () => String(e?.message || e) }));
    if (res.status !== 404 && res.status !== 429) break;
  }
  if (!res.ok) {
    const raw = await res.text();
    let detail = `HTTP ${res.status}`;
    try {
      detail = JSON.parse(raw)?.error?.message || detail;
    } catch (e) {
      // quiet: not JSON; the status is the detail
    }
    detail = String(detail).replace(/\s+/g, " ").slice(0, 200);
    if (res.status === 429 || res.status === 503 || res.status === 504) return { error: "busy", detail };
    if (res.status === 401 || res.status === 403) return { error: "bad_key", detail };
    if (res.status === 404) return { error: "no_model", detail };
    if (res.status === 400) return { error: "unreadable", detail };
    return { error: "ai_failed", detail };
  }
  const data = await res.json();
  const cand = data.candidates?.[0];
  if (data.promptFeedback?.blockReason || !cand || ["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST"].includes(cand.finishReason)) return { error: "unreadable" };
  try {
    return { result: normalizeCarId(JSON.parse((cand.content?.parts || []).map((p) => p.text || "").join("")), images.length) };
  } catch (e) {
    return { error: "ai_failed", detail: "the answer wasn't readable" };
  }
}
