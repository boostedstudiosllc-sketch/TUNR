// The share pages (/hosts, /join, /meets, /m/:slug) fetch the built
// index.html from the server. The address comes from the request, so a forged
// X-Forwarded-Host must never make the server fetch some other site (or an
// internal address) and serve that page, cached, as TUNR's.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { pageSource } from "../api/_lib/origin.js";
import { loadIndexHtml } from "../api/_lib/seo.js";
import hostsPage from "../api/_routes/hosts.js";
import joinPage from "../api/_routes/join.js";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});
const recordFetches = () => {
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    return new Response("<html><head><title>TUNR</title></head><body><div id=\"root\"></div></body></html>", { status: 200 });
  };
  return urls;
};
const fakeRes = () => {
  const r = { statusCode: 0, body: null, headers: {} };
  r.status = (c) => ((r.statusCode = c), r);
  r.send = (b) => ((r.body = b), r);
  r.json = (b) => ((r.body = b), r);
  r.setHeader = (k, v) => (r.headers[k] = v);
  return r;
};
const forged = { headers: { host: "tunr-gules.vercel.app", "x-forwarded-host": "169.254.169.254", "x-forwarded-proto": "http" } };
const evil = { headers: { host: "tunr-gules.vercel.app", "x-forwarded-host": "evil.example" } };

test("only TUNR's own addresses are fetched from", () => {
  assert.equal(pageSource("https://tunr-gules.vercel.app", {}), "https://tunr-gules.vercel.app");
  assert.equal(pageSource("https://evil.example", {}), "https://tunr-gules.vercel.app");
  assert.equal(pageSource("http://169.254.169.254", {}), "https://tunr-gules.vercel.app");
  assert.equal(pageSource("https://attacker.vercel.app", {}), "https://tunr-gules.vercel.app", "not any vercel.app site");
  assert.equal(pageSource("https://tunr.app", { SITE_URL: "https://tunr.app/" }), "https://tunr.app");
  assert.equal(pageSource("https://tunr-git-x.vercel.app", { VERCEL_BRANCH_URL: "tunr-git-x.vercel.app" }), "https://tunr-git-x.vercel.app");
  assert.equal(pageSource("https://abc123.vercel.app", { VERCEL_URL: "abc123.vercel.app" }), "https://abc123.vercel.app");
  assert.equal(pageSource("https://www.example-custom.com", { VERCEL_PROJECT_PRODUCTION_URL: "www.example-custom.com" }), "https://www.example-custom.com");
  assert.equal(pageSource("http://localhost:3000", {}), "http://localhost:3000", "local development");
  assert.equal(pageSource("https://evil.example", { SITE_URL: "https://tunr.app" }), "https://tunr.app", "falls back to SITE_URL when set");
});

test("a forged X-Forwarded-Host doesn't point the meet pages at another server", async () => {
  const urls = recordFetches();
  await loadIndexHtml(forged);
  await loadIndexHtml(evil);
  assert.deepEqual(urls, ["https://tunr-gules.vercel.app/index.html", "https://tunr-gules.vercel.app/index.html"]);
});

test("nor /hosts or /join", async () => {
  const urls = recordFetches();
  await hostsPage(forged, fakeRes());
  await joinPage(evil, fakeRes());
  assert.ok(urls.length === 2 && urls.every((u) => u === "https://tunr-gules.vercel.app/index.html"), urls.join(", "));
});
