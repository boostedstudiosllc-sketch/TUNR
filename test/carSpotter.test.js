import { test } from "node:test";
import assert from "node:assert/strict";
import { createHandler, readImages } from "../api/_routes/identify-car.js";
import { normalizeCarId, identifyCarWithGemini } from "../api/_lib/carSpotter.js";
import { ROUTE_NAMES } from "../api/[route].js";
import { viewAsk, yearsText, carName, sureText, garagePrefill, spotError } from "../src/lib/carSpotterRules.js";

const env = { VITE_SUPABASE_URL: "https://p.supabase.co", VITE_SUPABASE_ANON_KEY: "anon", GEMINI_API_KEY: "g" };
const IMG = { mime: "image/jpeg", data: Buffer.from("fake jpeg bytes").toString("base64") };
function res() {
  const r = { code: 0, body: null, headers: {} };
  r.status = (c) => ((r.code = c), r);
  r.json = (b) => ((r.body = b), r);
  r.setHeader = (k, v) => (r.headers[k] = v);
  return r;
}
const reply = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
const GOOD = { is_car: true, make: "Subaru", model: "WRX", generation: "VA (2015-2021)", year_from: 2015, year_to: 2021, trim: null, body: "sedan", confidence: 62, clues: "Hood scoop and the VA's headlights.", modified: "Aftermarket wheels", alternatives: [{ make: "Subaru", model: "WRX STI", years: "2015-2021" }], next_view: "rear", next_view_reason: "The wing and badges separate the WRX from the STI." };
function fetchFor({ start = { status: "ok" }, gemini = [200, { candidates: [{ content: { parts: [{ text: JSON.stringify(GOOD) }] }, finishReason: "STOP" }] }] } = {}) {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push({ url, init });
    if (url.endsWith("/rpc/start_car_id")) return reply(200, start);
    if (url.includes("generativelanguage")) return reply(gemini[0], gemini[1]);
    return reply(404, {});
  };
  f.calls = calls;
  return f;
}
const post = (body, token = "good") => ({ method: "POST", headers: token ? { authorization: `Bearer ${token}` } : {}, body });

test("the route is wired up", () => assert.ok(ROUTE_NAMES.includes("identify-car")));

test("photos: 1-3 real images, not too big", () => {
  assert.equal(readImages({ images: [IMG] }).length, 1);
  assert.equal(readImages({ images: [IMG, IMG, IMG] }).length, 3);
  assert.equal(readImages({ images: [] }), null);
  assert.equal(readImages({ images: [IMG, IMG, IMG, IMG] }), null, "four is too many");
  assert.equal(readImages({ images: [{ mime: "image/gif", data: IMG.data }] }), null, "jpeg/png/webp only");
  assert.equal(readImages({ images: [{ mime: "image/jpeg", data: "not base64!" }] }), null);
  assert.equal(readImages({ images: [{ mime: "image/jpeg", data: "A".repeat(2.1 * 1024 * 1024) }] }), null, "over 1.5 MB");
});

test("a check: counted as the member first, then Gemini sees every photo; plates never asked for", async () => {
  const f = fetchFor();
  const r = res();
  await createHandler({ env, fetchImpl: f })(post({ images: [IMG, IMG] }), r);
  assert.equal(r.code, 200);
  assert.equal(r.body.car.make, "Subaru");
  assert.equal(r.body.car.next_view, "rear");
  assert.equal(f.calls[0].url.endsWith("/rpc/start_car_id"), true, "the limit is checked before Gemini");
  assert.equal(f.calls[0].init.headers.Authorization, "Bearer good", "as the member");
  assert.deepEqual(JSON.parse(f.calls[0].init.body), { p_images: 2 });
  const g = JSON.parse(f.calls[1].init.body);
  assert.equal(g.contents[0].parts.filter((p) => p.inlineData).length, 2, "both photos together");
  assert.match(g.systemInstruction.parts[0].text, /Never read out, transcribe or mention license plates/);
  assert.ok(!JSON.stringify(g.generationConfig.responseSchema).match(/plate|vin/i), "nothing in the answer for a plate or VIN");
});

test("refusals say why, and nothing is spent", async () => {
  for (const [status, code] of [["rate_limited", 429], ["unconfirmed", 403], ["not_signed_in", 401]]) {
    const f = fetchFor({ start: { status } });
    const r = res();
    await createHandler({ env, fetchImpl: f })(post({ images: [IMG] }), r);
    assert.deepEqual([r.code, r.body.error], [code, status]);
    assert.equal(f.calls.some((c) => c.url.includes("generativelanguage")), false);
  }
  const bad = res();
  await createHandler({ env, fetchImpl: fetchFor() })(post({ images: [{ mime: "text/html", data: "x" }] }), bad);
  assert.deepEqual([bad.code, bad.body.error], [400, "bad_image"]);
  const out = res();
  await createHandler({ env, fetchImpl: fetchFor() })(post({ images: [IMG] }, null), out);
  assert.deepEqual([out.code, out.body.error], [401, "not_signed_in"]);
  const off = res();
  await createHandler({ env: { ...env, GEMINI_API_KEY: "" }, fetchImpl: fetchFor() })(post({ images: [IMG] }), off);
  assert.deepEqual([off.code, off.body.error], [503, "not_configured"]);
});

test("Gemini busy or blocked says so", async () => {
  const busy = res();
  await createHandler({ env, fetchImpl: fetchFor({ gemini: [503, { error: { message: "overloaded" } }] }) })(post({ images: [IMG] }), busy);
  assert.deepEqual([busy.code, busy.body.error], [503, "busy"]);
  const blocked = await identifyCarWithGemini({ apiKey: "g", images: [IMG], fetchImpl: async () => reply(200, { candidates: [{ finishReason: "SAFETY" }] }) });
  assert.equal(blocked.error, "unreadable");
});

test("the answer is cleaned up", () => {
  const c = normalizeCarId({ ...GOOD, confidence: 140, year_from: 2021, year_to: 2015, alternatives: [...GOOD.alternatives, { make: "", model: "x" }, { make: "A", model: "B" }, { make: "C", model: "D" }, { make: "E", model: "F" }] });
  assert.equal(c.confidence, 100);
  assert.deepEqual([c.year_from, c.year_to], [2015, 2021], "years in order");
  assert.equal(c.next_view, "none", "sure enough: no extra photo asked for");
  assert.equal(c.alternatives.length, 3);
  const notCar = normalizeCarId({ is_car: false, make: "Subaru", next_view: "none", confidence: 90 });
  assert.equal(notCar.make, null);
  assert.equal(notCar.next_view, "side", "no car seen: ask for a clear side shot");
  assert.equal(normalizeCarId({ ...GOOD, year_from: 1700 }).year_from, null);
  assert.equal(normalizeCarId({ ...GOOD, next_view: "license_plate" }).next_view, "none", "only known views");
});

test("words: the next photo, years, how sure, the garage", () => {
  assert.deepEqual(viewAsk({ next_view: "rear", next_view_reason: "Badges" }), { title: "Take one of the back", how: "Straight on, so the taillights, badges and exhaust are in the shot.", why: "Badges" });
  assert.equal(viewAsk({ next_view: "none" }), null);
  assert.equal(yearsText({ year_from: 2015, year_to: 2021 }), "2015–2021");
  assert.equal(yearsText({ year_from: 2019, year_to: 2019 }), "2019");
  assert.equal(carName({ make: "Subaru", model: "WRX" }), "Subaru WRX");
  assert.equal(sureText(90), "Pretty sure");
  assert.equal(sureText(62), "Probably");
  assert.equal(sureText(10), "Just a guess");
  assert.deepEqual(garagePrefill(GOOD), { make: "Subaru", model: "WRX", year: "" }, "a range of years isn't a year");
  assert.deepEqual(garagePrefill({ ...GOOD, year_from: 2019, year_to: 2019 }), { make: "Subaru", model: "WRX", year: 2019 });
  assert.equal(garagePrefill({ is_car: false }), null);
  assert.match(spotError("rate_limited"), /12 an hour and 40 a day/);
  assert.equal(spotError("odd"), "Couldn't check that car. (odd)");
});
