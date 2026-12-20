// The security headers every page gets (vercel.json): a Content-Security-Policy
// that stops injected scripts from running, no framing (clickjacking), no
// MIME sniffing, and no full page addresses sent to other sites.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const read = (f) => readFile(new URL(`../${f}`, import.meta.url), "utf8");
const headersFor = async () => {
  const cfg = JSON.parse(await read("vercel.json"));
  const all = (cfg.headers || []).find((h) => h.source === "/(.*)");
  assert.ok(all, "vercel.json has headers for every page");
  return Object.fromEntries(all.headers.map((h) => [h.key.toLowerCase(), h.value]));
};
const directives = (csp) => Object.fromEntries(csp.split(";").map((d) => d.trim().split(/\s+/)).filter((d) => d[0]).map(([k, ...v]) => [k, v]));

test("every page gets the security headers", async () => {
  const h = await headersFor();
  assert.equal(h["x-content-type-options"], "nosniff");
  assert.equal(h["x-frame-options"], "DENY");
  assert.equal(h["referrer-policy"], "strict-origin-when-cross-origin");
  assert.ok(h["content-security-policy"]);
});

test("the CSP only runs TUNR's own scripts", async () => {
  const csp = directives((await headersFor())["content-security-policy"]);
  for (const k of ["default-src", "script-src", "object-src", "base-uri", "frame-ancestors", "form-action"]) assert.ok(csp[k], `${k} is set`);
  assert.ok(!csp["script-src"].includes("'unsafe-inline'"), "no inline scripts (an injected <script> wouldn't run)");
  assert.ok(!csp["script-src"].includes("'unsafe-eval'"), "no eval");
  assert.ok(!csp["script-src"].some((s) => s === "https:" || s === "*" || s === "data:" || s === "blob:"), "no wide-open script sources");
  assert.deepEqual(csp["object-src"], ["'none'"]);
  assert.deepEqual(csp["frame-ancestors"], ["'none'"], "TUNR can't be framed by another site");
  assert.deepEqual(csp["base-uri"], ["'self'"]);
});

test("index.html's inline scripts are allowed by hash (update vercel.json when you change one)", async () => {
  const html = await read("index.html");
  const csp = directives((await headersFor())["content-security-policy"]);
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.ok(inline.length > 0);
  for (const body of inline) {
    const hash = `'sha256-${createHash("sha256").update(body).digest("base64")}'`;
    assert.ok(csp["script-src"].includes(hash), `add ${hash} to script-src in vercel.json for:\n${body.trim().slice(0, 80)}`);
  }
});

test("scripts the app loads from other sites are allowed", async () => {
  const csp = directives((await headersFor())["content-security-policy"]);
  for (const f of ["src/lib/mapboxLoader.js", "src/components/MapView.jsx"]) {
    const src = await read(f);
    for (const [, url] of src.matchAll(/script\.src = "(https:\/\/[^"/]+)/g)) assert.ok(csp["script-src"].includes(url), `${url} (${f}) is in script-src`);
  }
});
