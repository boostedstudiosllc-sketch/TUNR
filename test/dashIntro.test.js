import test from "node:test";
import assert from "node:assert/strict";
import { INTRO_TIMING, ZOOM, introSeen, markIntroSeen, introPlan } from "../src/lib/dashIntro.js";
import { rowFor } from "../src/lib/featureRules.js";

const memory = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
};

test("the intro plays once per visit (not again on every screen)", () => {
  const s = memory();
  assert.equal(introSeen(s), false);
  markIntroSeen(s);
  assert.equal(introSeen(s), true);
});

test("blocked storage: it doesn't replay forever, and saving doesn't crash", () => {
  const blocked = { getItem: () => { throw new Error("SecurityError"); }, setItem: () => { throw new Error("SecurityError"); } };
  assert.equal(introSeen(blocked), true);
  assert.doesNotThrow(() => markIntroSeen(blocked));
});

test("the steps happen in order and it's over in under three seconds", () => {
  const t = INTRO_TIMING;
  assert.ok(t.lightAt < t.zoomAt && t.zoomAt < t.fadeAt && t.fadeAt < t.doneAt);
  assert.ok(t.fadeAt > t.zoomAt && t.fadeAt < t.zoomAt + t.zoomMs, "the fade starts during the zoom and finishes the move");
  assert.ok(t.doneAt >= t.zoomAt + t.zoomMs, "the zoom is done before the app takes over");
  assert.ok(t.doneAt <= 3000, "short: people came for meets");
  assert.ok(ZOOM >= 2 && ZOOM <= 4, "a small zoom, so the screen doesn't turn blurry");
});

test("it plays only when the switch is known and at ALL, once, and never for reduced motion", () => {
  const all = rowFor("dash_intro", "everyone");
  assert.equal(introPlan({ row: all, seen: false, reducedMotion: false }), "play");
  assert.equal(introPlan({ row: null, seen: false, reducedMotion: false }), "wait", "switches not loaded yet: don't guess");
  assert.equal(introPlan({ row: rowFor("dash_intro", "off"), seen: false, reducedMotion: false }), "skip");
  assert.equal(introPlan({ row: rowFor("dash_intro", "admins"), seen: false, reducedMotion: false }), "skip", "signed out, admins-only means no");
  assert.equal(introPlan({ row: rowFor("dash_intro", "admins"), seen: false, reducedMotion: false, viewer: { id: "a1", isAdmin: true } }), "play", "an admin trying it at ADMINS sees it");
  assert.equal(introPlan({ row: rowFor("dash_intro", "50"), seen: false, reducedMotion: false }), "skip", "a rollout share needs a signed-in member");
  assert.equal(introPlan({ row: all, seen: true, reducedMotion: false }), "skip", "already seen on this phone");
  assert.equal(introPlan({ row: null, seen: true, reducedMotion: false }), "skip", "seen: no need to wait for the switches");
  assert.equal(introPlan({ row: all, seen: false, reducedMotion: true }), "skip");
});

test("each visit counts afresh: it's kept per tab (sessionStorage), not forever", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../src/lib/dashIntro.js", import.meta.url), "utf8");
  assert.match(src, /storage = globalThis\.sessionStorage/, "seen this visit, not seen forever");
  assert.doesNotMatch(src, /localStorage/);
  const main = readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");
  assert.match(main, /<IntroGate \/>/, "over the whole app, signed in or out");
});

test("the intro can't be skipped: no SKIP button and no tap-to-skip", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../src/components/DashIntro.jsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /\bSKIP\b/);
  assert.doesNotMatch(src, /onClick=\{finish\}|onClick=\{\(e\) => \(e\.stopPropagation\(\), finish\(\)\)\}/);
});

test("the intro and welcome screen credit Boosted Studios and don't tie TUNR to one state", async () => {
  const { readFileSync } = await import("node:fs");
  for (const f of ["DashIntro.jsx", "Welcome.jsx"]) {
    const src = readFileSync(new URL(`../src/components/${f}`, import.meta.url), "utf8");
    assert.match(src, />BY BOOSTED STUDIOS</, f);
    assert.doesNotMatch(src, /YOUR CAR SCENE/, f);
    assert.doesNotMatch(src, /GEORGIA'S CAR SCENE/i, f);
  }
});
