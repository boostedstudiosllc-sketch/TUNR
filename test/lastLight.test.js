import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { BANK, norm, matchAnswer, questionFor, questionById, rarestMissed, asked } from "../api/_lib/lastLight.js";
import { createHandler, atlDay } from "../api/_routes/last-light.js";
import * as rules from "../src/lib/lastLightRules.js";
import { TIERS, milesFor, stopFor, nextStop, STOPS, photoUrl, lightError } from "../src/lib/lastLightRules.js";

const q = (id) => questionById(id);
const said = (id, text) => matchAnswer(q(id), text)?.name ?? null;

test("every question: 5 rarity tiers, no spelling used twice, no answer key twice", () => {
  assert.ok(BANK.length >= 15);
  for (const question of BANK) {
    assert.ok(question.q && question.hint, question.id);
    const spellings = new Map();
    const keys = new Set();
    for (const a of question.answers) {
      assert.ok(a.tier >= 1 && a.tier <= 5 && a.miles === milesFor(a.tier), `${question.id}: ${a.name}`);
      assert.ok(!keys.has(a.key), `${question.id}: key ${a.key} twice`);
      keys.add(a.key);
      for (const s of a.spellings) {
        assert.ok(s, `${question.id}: ${a.name} has an empty spelling`);
        assert.ok(!spellings.has(s), `${question.id}: "${s}" is both ${spellings.get(s)} and ${a.name}`);
        spellings.set(s, a.name);
      }
    }
    for (let t = 1; t <= 5; t++) assert.ok(question.answers.some((a) => a.tier === t), `${question.id} has tier ${t}`);
  }
});

test("spelling, spaces, dashes, accents and capitals don't matter", () => {
  assert.equal(norm(" Mercedes-Benz "), "mercedesbenz");
  assert.equal(norm("Citroën"), "citroen");
  assert.equal(norm("Lynk & Co"), "lynkandco");
  assert.equal(said("brands", "mercedes benz"), "Mercedes-Benz");
  assert.equal(said("brands", "chevy"), "Chevrolet");
  assert.equal(said("brands", "CITROEN"), "Citroën");
  assert.equal(said("engines", "2jz gte"), "2JZ");
  assert.equal(said("popups", "mazda rx7"), "Mazda RX-7");
});

test("the make can lead: 'Toyota Supra' counts for the Toyota question", () => {
  assert.equal(said("toyota", "Toyota Supra"), "Supra");
  assert.equal(said("honda", "acura nsx"), "NSX");
  assert.equal(said("bmw", "BMW M3"), "M3");
  assert.equal(said("toyota", "toyota"), null, "the make alone isn't a model");
});

test("small typos count in longer words, never a different number or a toss-up", () => {
  assert.equal(said("brands", "lamborgini"), "Lamborghini");
  assert.equal(said("brands", "koenigseg"), "Koenigsegg");
  assert.equal(said("brands", "fored"), null, "short words must be exact");
  assert.equal(said("engines", "rb27"), null);
  assert.equal(said("porsche", "924"), "924");
  assert.equal(said("porsche", "934"), null, "924 isn't 934");
  assert.equal(said("engines", "rb25"), "RB25");
  assert.equal(said("brands", ""), null);
  assert.equal(said("brands", "   "), null);
});

test("one question a day, the same for everyone, the whole bank before a repeat", () => {
  assert.equal(questionFor("2026-12-07").id, questionFor("2026-12-07").id);
  const seen = new Set();
  const start = Date.parse("2026-12-07T12:00:00Z");
  for (let i = 0; i < BANK.length; i++) seen.add(questionFor(new Date(start + i * 86400000).toISOString().slice(0, 10)).id);
  assert.equal(seen.size, BANK.length);
  assert.notEqual(questionFor("2026-12-07").id, questionFor("2026-12-08").id);
  assert.equal(atlDay(new Date("2026-12-07T04:30:00Z")), "2026-12-06", "Atlanta's day, not UTC's");
});

test("rarity, miles and the sunset stops", () => {
  assert.deepEqual(Object.values(TIERS).map((t) => t.miles), [3, 8, 20, 45, 100]);
  assert.equal(stopFor(0).name, "Golden hour");
  assert.equal(stopFor(211).name, "Last light");
  assert.equal(nextStop(211), null);
  assert.equal(nextStop(0).at, 5);
  for (const s of [...STOPS, { photo: "start" }, { photo: "icon" }]) assert.ok(existsSync(new URL(`../public${photoUrl(s.photo)}`, import.meta.url)), `photo ${s.photo}`);
  assert.match(lightError("not_signed_in", "Couldn't send that answer."), /^Couldn't send that answer\. \(Sign in/);
  assert.match(lightError("weird"), /\(weird\)/);
});

test("the end of a drive shows the rarest answers you didn't give", () => {
  const missed = rarestMissed(q("brands"), ["tucker"], 6, "2026-12-07");
  assert.equal(missed.length, 6);
  assert.deepEqual(missed.map((a) => a.tier), [5, 5, 5, 4, 4, 4], "three Unicorns, three Deep cuts");
  assert.ok(missed.every((a) => a.key !== "tucker"), "not ones you said");
  assert.deepEqual(rarestMissed(q("brands"), [], 6, "2026-12-07"), rarestMissed(q("brands"), [], 6, "2026-12-07"), "the same all day");
  assert.notDeepEqual(rarestMissed(q("brands"), [], 6, "2026-12-07"), rarestMissed(q("brands"), [], 6, "2026-12-08"), "a new mix tomorrow");
  assert.deepEqual(Object.keys(asked(q("brands"))).sort(), ["count", "hint", "id", "q"], "a question never carries its answers");
});

// The route, with a fake Supabase.
function fakeServer({ user = { id: "11111111-1111-1111-1111-111111111111" }, run = null, play } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, body: init.body ? JSON.parse(init.body) : null });
    const reply = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
    if (url.endsWith("/auth/v1/user")) return user ? reply(200, user) : reply(401, { msg: "bad jwt" });
    if (url.includes("/rest/v1/last_light_runs")) return reply(200, run ? [run] : []);
    if (url.endsWith("/rpc/last_light_play")) return reply(200, play(JSON.parse(init.body)));
    if (url.endsWith("/rpc/last_light_day_stats")) return reply(200, { players: 4, counts: { toyota: 4, tucker: 1 } });
    return reply(404, { message: "no route" });
  };
  return { fetchImpl, calls };
}
const env = { VITE_SUPABASE_URL: "https://db.test", SUPABASE_SERVICE_ROLE_KEY: "service", VITE_SUPABASE_ANON_KEY: "anon" };
const now = () => new Date("2026-12-07T17:00:00Z");
async function hit(handler, body, headers = { authorization: "Bearer token" }) {
  let status = 200;
  let json;
  const res = {
    status(s) {
      status = s;
      return this;
    },
    json(j) {
      json = j;
      return this;
    },
    setHeader() {},
  };
  await handler({ method: "POST", headers, body }, res);
  return { status, json };
}

test("route: today's answer is matched on the server and recorded as the service", async () => {
  const today = questionFor("2026-12-07");
  const answer = today.answers.find((a) => a.tier === 5);
  const { fetchImpl, calls } = fakeServer({ play: (b) => ({ status: "ok", run: { answers: [{ key: b.p_key, name: b.p_name, tier: b.p_tier, miles: b.p_miles }], misses: 0, miles: b.p_miles, points: 0, done: false } }) });
  const handler = createHandler({ env, fetchImpl, now });
  const r = await hit(handler, { action: "answer", text: answer.name.toLowerCase() });
  assert.equal(r.status, 200);
  assert.equal(r.json.matched.name, answer.name);
  const sent = calls.find((c) => c.url.endsWith("/rpc/last_light_play")).body;
  assert.deepEqual([sent.p_user, sent.p_day, sent.p_question, sent.p_key, sent.p_tier, sent.p_miles, sent.p_park], ["11111111-1111-1111-1111-111111111111", "2026-12-07", today.id, answer.key, 5, 100, false]);
});

test("route: a wrong answer is sent as a miss; parking ends with the day's numbers", async () => {
  const today = questionFor("2026-12-07");
  let last;
  const { fetchImpl } = fakeServer({
    play: (b) => {
      last = b;
      return { status: "ok", run: { answers: [{ key: "toyota", name: "Toyota", tier: 1, miles: 3 }], misses: 1, miles: 3, points: 0, done: b.p_park } };
    },
  });
  const handler = createHandler({ env, fetchImpl, now });
  const miss = await hit(handler, { action: "answer", text: "definitely not a car" });
  assert.equal(miss.json.matched, null);
  assert.equal(last.p_key, null);
  const parked = await hit(handler, { action: "park" });
  assert.equal(last.p_park, true);
  assert.equal(parked.json.end.players, 4);
  assert.equal(parked.json.end.said.toyota, 100);
  assert.ok(parked.json.end.missed.length > 0);
  assert.equal(today.id, last.p_question);
});

test("route: today's drive needs a signed-in member and a sane answer", async () => {
  const { fetchImpl } = fakeServer({ user: null, play: () => ({ status: "ok" }) });
  const handler = createHandler({ env, fetchImpl, now });
  assert.equal((await hit(handler, { action: "today" }, {})).status, 401);
  assert.equal((await hit(handler, { action: "today" })).json.error, "not_signed_in");
  const ok = createHandler({ env, fetchImpl: fakeServer({ play: () => ({ status: "unconfirmed" }) }).fetchImpl, now });
  assert.equal((await hit(ok, { action: "answer", text: "x".repeat(61) })).status, 400);
  assert.equal((await hit(ok, { action: "answer", text: "  " })).status, 400);
  assert.equal((await hit(ok, { action: "answer", text: "Toyota" })).status, 403, "unconfirmed accounts are told");
  assert.equal((await hit(ok, { action: "wat" })).status, 400);
  assert.equal((await hit(createHandler({ env: {}, fetchImpl, now }), { action: "today" })).status, 503);
});

test("route: practice never hands out today's question or its answers", async () => {
  const handler = createHandler({ env: {}, fetchImpl: async () => assert.fail("practice needs no database"), now });
  const today = questionFor("2026-12-07").id;
  for (let i = 0; i < 40; i++) {
    const r = await hit(handler, { action: "practice" }, {});
    assert.notEqual(r.json.question.id, today);
    assert.equal(r.json.question.answers, undefined);
  }
  assert.equal((await hit(handler, { action: "check", id: today, text: "x" }, {})).status, 404);
  assert.equal((await hit(handler, { action: "reveal", id: today, keys: [] }, {})).status, 404);
  const other = BANK.find((b) => b.id !== today);
  const pick = other.answers[0];
  assert.equal((await hit(handler, { action: "check", id: other.id, text: pick.name }, {})).json.matched.key, pick.key);
  assert.equal((await hit(handler, { action: "reveal", id: other.id, keys: [] }, {})).json.missed.length, 6);
});

// Security audit (security-auditor).

// The GitHub repo is public, so the answer lists can be read by anyone. The
// owner's call: Last Light is just for fun, so knowing them wins nothing.
test("security: Last Light pays no points (its answers are public)", () => {
  const latest = readFileSync(new URL("../supabase/migrations/159_last_light_no_points.sql", import.meta.url), "utf8");
  assert.match(latest, /create or replace function public\.last_light_play\(/, "159 replaces the drive function");
  assert.doesNotMatch(latest, /point_ledger/, "a drive never writes points");
  const later = readdirSync(new URL("../supabase/migrations/", import.meta.url)).filter((f) => f > "159" && /^\d+_.*\.sql$/.test(f));
  for (const f of later) {
    const sql = readFileSync(new URL(`../supabase/migrations/${f}`, import.meta.url), "utf8");
    assert.ok(!/last_light_play/.test(sql) || !/point_ledger/.test(sql), `${f} mustn't start paying points for Last Light again`);
  }
  assert.equal(rules.POINTS, undefined);
  assert.equal(rules.pointsFor, undefined);
  const screen = readFileSync(new URL("../src/components/LastLight.jsx", import.meta.url), "utf8");
  assert.doesNotMatch(screen.replace(/no points/gi, ""), /points/i, "the game never promises points");
});

test("security: practice never hands out tomorrow's question either (it's today's at midnight)", async () => {
  const handler = createHandler({ env: {}, fetchImpl: async () => assert.fail("practice needs no database"), now });
  const tomorrow = questionFor("2026-12-08").id;
  for (let i = 0; i < 60; i++) assert.notEqual((await hit(handler, { action: "practice" }, {})).json.question.id, tomorrow);
  assert.equal((await hit(handler, { action: "check", id: tomorrow, text: "x" }, {})).status, 404);
  assert.equal((await hit(handler, { action: "reveal", id: tomorrow, keys: [] }, {})).status, 404);
});

test("security: junk practice bodies are a bad request, not a crash", async () => {
  const handler = createHandler({ env: {}, fetchImpl: async () => assert.fail("practice needs no database"), now });
  assert.equal((await hit(handler, "null", {})).status, 400);
  const deep = `${"[".repeat(20000)}${"]".repeat(20000)}`;
  assert.equal((await hit(handler, `{"action":"practice","skip":${deep}}`, {})).status, 200);
  const other = BANK.find((b) => b.id !== questionFor("2026-12-07").id && b.id !== questionFor("2026-12-08").id);
  assert.equal((await hit(handler, `{"action":"reveal","id":"${other.id}","keys":${deep}}`, {})).status, 200);
});
