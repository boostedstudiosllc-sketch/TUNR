// Links, addresses and pages built from what other people typed.
// Bugs covered (docs/BUG_INVENTORY.md): javascript: links on meets and perks
// (57eaf73 / 176), forged X-Forwarded-Host page fetches (57eaf73), "$"
// patterns scrambling shared meet pages (57eaf73), the CRON_SECRET check
// (57eaf73), off-site car photos handed to the garage (afa4183 / 172),
// photographer links, found-meet flyer links (c59ad67).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fc, check, checkAsync, pieces, NASTY } from "./_fc.js";
import { webLink } from "../../src/lib/safeUrl.js";
import { photoPageLink } from "../../src/lib/photographer.js";
import { prefillPhoto, garagePrefill } from "../../src/lib/carSpotterRules.js";
import { pageSource, HOME_ORIGIN } from "../../api/_lib/origin.js";
import { requestOrigin, injectPage, escapeHtml, loadIndexHtml } from "../../api/_lib/seo.js";
import { sameSecret, cronGate, bearerOf } from "../../api/_lib/cron.js";
import { checkFoundMeets } from "../../scripts/check-found-meets.mjs";

const SCHEMES = ["javascript:", "JaVaScRiPt:", " javascript:", "java\tscript:", "data:", "vbscript:", "mailto:", "file:", "blob:", "http:", "https:", "HTTPS:", "http://", "https://", "//", "\\\\", ""];
const HOSTS = ["evil.example", "www.instagram.com", "localhost", "127.0.0.1", "x", "a.b:8080", "site.example:443", "xn--80ak6aa92e.com", "[::1]", "user:pw@evil.example", "evil.example#@tunr.app", "%0a", "&colon;"];
const PATHS = ["/", "/p/abc", "?a=1", "#x", "/a b", "/<script>", '/" onmouseover="x', "/'", "/%3Cs%3E", "/\u0000", "alert(1)", "/../..", ":80"];
const linkish = pieces([...SCHEMES, ...HOSTS, ...PATHS, ...NASTY], { maxPieces: 6 });

test("webLink: for any string, the answer is null or an http(s) link with a dotted host and nothing that breaks out of an attribute", async () => {
  await check(
    fc.property(fc.oneof(linkish, fc.string(), fc.webUrl()), (x) => {
      const r = webLink(x);
      if (r === null) return true;
      assert.match(r, /^https?:\/\/[^\s<>"\\]+$/i, `${JSON.stringify(x)} → ${r}`);
      const u = new URL(r);
      assert.ok(u.protocol === "http:" || u.protocol === "https:", r);
      assert.ok(u.hostname.includes("."), r);
      return true;
    }),
    2000
  );
});

test("webLink: a link it lets through is let through again unchanged (idempotent)", async () => {
  await check(
    fc.property(fc.oneof(linkish, fc.webUrl()), (x) => {
      const r = webLink(x);
      return r === null || webLink(r) === r;
    }),
    1000
  );
});

test("webLink: any scheme other than http(s), in any case and after any spaces, is refused", async () => {
  const scheme = fc
    .tuple(fc.constantFrom("javascript", "data", "vbscript", "mailto", "file", "blob", "tel", "intent", "chrome", "ftp", "ws"), fc.array(fc.boolean(), { maxLength: 10 }))
    .map(([s, caps]) => [...s].map((c, i) => (caps[i] ? c.toUpperCase() : c)).join(""));
  await check(
    fc.property(fc.constantFrom("", " ", "  ", "\u00a0"), scheme, fc.string({ maxLength: 30 }), (lead, s, rest) => webLink(`${lead}${s}:${rest}`) === null),
    1000
  );
});

test("photoPageLink: null or an http(s) link a viewer can safely open (the webLink rule)", async () => {
  await check(
    fc.property(fc.oneof(linkish, fc.string(), fc.constantFrom("@a", "@boosted.photo", "boostedphoto", "site.com")), (x) => {
      const r = photoPageLink(x);
      if (r === null) return true;
      assert.match(r.href, /^https?:\/\/[^\s<>"]+$/i, `${JSON.stringify(x)} → ${r.href}`);
      assert.ok(new URL(r.href).hostname.includes("."), r.href);
      assert.ok(webLink(r.href), `${r.href}: the same rule as every other outside link`);
      return true;
    }),
    1000,
    // Found by this test (seeds 1-3): a quote in the host came back in the href.
    [['"evil.example'], ['."'], ['"evil.example#@tunr.app']]
  );
});

// Built from parts whose validity we know, so the answer can be predicted.
const SUPA = "https://abcdefghijklmnopqrst.supabase.co";
const photoParts = fc.record({
  origin: fc.constantFrom(SUPA, "http://localhost:54321", "http://127.0.0.1:54321", "https://evil.example", "https://abcdefghijklmnopqrst.supabase.co.evil.example", "https://short.supabase.co", "http://abcdefghijklmnopqrst.supabase.co", "javascript:alert(1)//"),
  bucket: fc.constantFrom("vehicle-photos", "avatars", "event-photos", "vehicle-photos-x"),
  owner: fc.constantFrom("me", "someone"),
  file: fc.constantFrom("car.jpg", "a_b-1.webp", "x.png?track=1", "../x.jpg", "a b.jpg", "x.jpg#frag"),
  pinned: fc.boolean(),
});
const ME = "11111111-1111-1111-1111-111111111111";
const THEM = "22222222-2222-2222-2222-222222222222";

test("prefillPhoto: the garage only takes the member's own vehicle-photos upload on TUNR's storage, never any other link", async () => {
  await check(
    fc.property(photoParts, ({ origin, bucket, owner, file, pinned }) => {
      const url = `${origin}/storage/v1/object/public/${bucket}/${owner === "me" ? ME : THEM}/${file}`;
      const ourStorage = origin === SUPA || /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin);
      const plainFile = /^[A-Za-z0-9._-]+$/.test(file);
      const expected = ourStorage && bucket === "vehicle-photos" && plainFile && (!pinned || owner === "me");
      assert.equal(prefillPhoto(url, pinned ? ME : ""), expected, url);
      // And the garage form never gets a photo the rule refused.
      const p = garagePrefill({ is_car: true, make: "BMW", model: "M3" }, url, pinned ? ME : "");
      assert.equal("photoUrl" in p, expected);
      return true;
    }),
    600
  );
});

const evilHost = fc.constantFrom("evil.example", "169.254.169.254", "attacker.vercel.app", "tunr-gules.vercel.app.evil.example", "TUNR-GULES.VERCEL.APP", "tunr-gules.vercel.app", "tunr.app", "localhost:3000", "127.0.0.1:5173", "localhost.evil.example", "tunr-gules.vercel.app:444");
const originArb = fc.oneof(
  fc.tuple(fc.constantFrom("https://", "http://", "HTTPS://", "ftp://", "", "//"), evilHost, fc.constantFrom("", "/", "/x?y", "#@tunr-gules.vercel.app", "@evil.example")).map((a) => a.join("")),
  fc.string()
);
const envArb = fc.record(
  {
    SITE_URL: fc.constantFrom("https://tunr.app", "https://tunr.app/", "tunr.app", "", "not a url"),
    VERCEL_URL: fc.constantFrom("abc123.vercel.app", ""),
    VERCEL_BRANCH_URL: fc.constantFrom("tunr-git-x.vercel.app", ""),
    VERCEL_PROJECT_PRODUCTION_URL: fc.constantFrom("www.example-custom.com", ""),
  },
  { requiredKeys: [] }
);
const ownHosts = (env) =>
  new Set(
    [HOME_ORIGIN, env.SITE_URL, env.VERCEL_URL, env.VERCEL_BRANCH_URL, env.VERCEL_PROJECT_PRODUCTION_URL]
      .filter((v) => v && v !== "not a url")
      .map((v) => new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`).host.toLowerCase())
  );

test("pageSource: whatever origin a request claims, the server only fetches from TUNR's own addresses (or localhost while developing)", async () => {
  await check(
    fc.property(originArb, envArb, (origin, env) => {
      const r = pageSource(origin, env);
      const u = new URL(r);
      const local = u.protocol === "http:" && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(u.host);
      assert.ok(local || (u.protocol === "https:" && ownHosts(env).has(u.host)), `${origin} with ${JSON.stringify(env)} → ${r}`);
      assert.equal(u.pathname, "/");
      assert.equal(r, `${u.protocol}//${u.host}`, "a bare origin, nothing after the host");
      return true;
    }),
    1000
  );
});

test("requestOrigin: any Host / X-Forwarded-Host / proto headers give TUNR's address or a plain host name, never markup or a path", async () => {
  const header = fc.oneof(evilHost, pieces(["evil.example", "/", "@", '"', "<", " ", ":", "80", "a", "."], { maxPieces: 5 }), fc.string());
  await check(
    fc.property(fc.record({ host: header, "x-forwarded-host": header, "x-forwarded-proto": fc.constantFrom("http", "https", "javascript", "") }, { requiredKeys: [] }), (headers) => {
      const r = requestOrigin({ headers });
      assert.ok(r === HOME_ORIGIN || /^https?:\/\/[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/.test(r), `${JSON.stringify(headers)} → ${r}`);
      return true;
    }),
    1000
  );
});

test("loadIndexHtml: a forged request never makes the server fetch another site's page", async () => {
  const real = globalThis.fetch;
  try {
    await checkAsync(
      fc.asyncProperty(fc.record({ host: evilHost, "x-forwarded-host": fc.option(evilHost), "x-forwarded-proto": fc.constantFrom("http", "https") }, { requiredKeys: ["host"] }), async (headers) => {
        const urls = [];
        globalThis.fetch = async (url) => {
          urls.push(String(url));
          return new Response('<html><head><title>TUNR</title></head><body><div id="root"></div></body></html>', { status: 200 });
        };
        await loadIndexHtml({ headers });
        const allowed = ownHosts(process.env);
        for (const u of urls) {
          const { protocol, host } = new URL(u);
          assert.ok((protocol === "https:" && allowed.has(host)) || (protocol === "http:" && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)), `${JSON.stringify(headers)} fetched ${u}`);
        }
        return true;
      }),
      200
    );
  } finally {
    globalThis.fetch = real;
  }
});

const INDEX = '<!doctype html><html><head><meta name="description" content="x" /><title>TUNR</title><script>theme()</script></head><body><div id="root"></div></body></html>';
const pageText = pieces([...NASTY, "</head>", "<head>", "<title>", "</title>", "<!--seo-->", "<!--/seo-->", "<div id=\"root\"></div>", "Meet", " "], { maxPieces: 10 });

test("injectPage: any title or description (with $ patterns, markup, comments) is written as typed, once, and the page is never copied into itself", async () => {
  await check(
    fc.property(pageText, pageText, fc.option(fc.constantFrom("https://x.supabase.co/a.jpg", 'javascript:alert(1)', 'https://x/"><script>')), (title, description, image) => {
      const html = injectPage(INDEX, { title, description, url: "https://tunr.test/m/x", image, jsonLd: [{ name: title, description }], body: "<main>body</main>" });
      assert.equal((html.match(/<head>/g) || []).length, 1, "one <head>");
      assert.equal((html.match(/<\/head>/g) || []).length, 1, "one </head>");
      assert.equal((html.match(/theme\(\)/g) || []).length, 1, "the page's own script once");
      assert.equal((html.match(/<main>body<\/main>/g) || []).length, 1, "the body once");
      assert.ok(html.includes(`<title>${escapeHtml(title)}</title>`), "the title as typed");
      assert.ok(!/<script>(?!theme\(\))[^<]*<\/script>/.test(html.replace(/<script type="application\/ld\+json">[^<]*<\/script>/g, "")), "no new scripts");
      return true;
    }),
    800
  );
});

test("escapeHtml: never leaves markup or a quote, and reads back as the original text", async () => {
  const unescape = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  await check(
    fc.property(fc.oneof(fc.string(), pageText), (s) => {
      const e = escapeHtml(s);
      assert.ok(!/[<>"]/.test(e));
      assert.ok(!/&(?!(amp|lt|gt|quot);)/.test(e), "every & starts an entity");
      assert.equal(unescape(e), String(s));
      return true;
    }),
    1000
  );
});

// Header values arrive as latin-1 strings (Node), and CRON_SECRET is plain text.
const headerText = fc.string({ unit: fc.integer({ min: 0x20, max: 0xff }).map((c) => String.fromCharCode(c)), maxLength: 40 });

test("sameSecret: true exactly when both are the same non-empty text", async () => {
  await check(
    fc.property(fc.oneof(headerText, fc.constantFrom("", "s3cret")), fc.oneof(headerText, fc.constantFrom("", "s3cret")), (a, b) => sameSecret(a, b) === (a === b && a !== "")),
    2000
  );
  // Near misses: one character changed, dropped or added.
  await check(
    fc.property(headerText.filter((s) => s.length > 0), fc.nat(), fc.constantFrom("change", "drop", "add"), (s, i, how) => {
      const at = i % s.length;
      const other = how === "drop" ? s.slice(0, at) + s.slice(at + 1) : how === "add" ? s + "x" : s.slice(0, at) + (s[at] === "a" ? "b" : "a") + s.slice(at + 1);
      return sameSecret(other, s) === (other === s && other !== "");
    }),
    1000
  );
});

test("cronGate: with CRON_SECRET set, a run starts exactly when the bearer is that secret, and the open limiter is never asked", async () => {
  await checkAsync(
    fc.asyncProperty(headerText.filter((s) => s.trim().length > 0), fc.oneof(headerText, fc.constant(null)), fc.constantFrom("Bearer ", "bearer ", "BEARER  ", "", "Basic "), fc.boolean(), async (secret, guess, prefix, exact) => {
      const given = exact ? secret : guess;
      const req = { headers: given == null ? {} : { authorization: `${prefix}${given}` } };
      let asked = false;
      const r = await cronGate(req, { CRON_SECRET: secret }, async () => ((asked = true), true));
      assert.equal(asked, false);
      assert.equal(r.ok, bearerOf(req) === secret, JSON.stringify({ secret, req }));
      if (!r.ok) assert.deepEqual(r, { ok: false, status: 401, error: "bad_cron_secret" });
      return true;
    }),
    500
  );
});

test("found-meets batch file: a flyer or source link that isn't https is always reported", async () => {
  const good = { title: "Lot Meet", starts_local: "2026-12-12T19:00", location: "Lot, Atlanta, GA", source_url: "https://example.com/a" };
  await check(
    fc.property(linkish, (link) => {
      const flyer = checkFoundMeets({ meets: [{ ...good, flyer_url: link }] });
      const source = checkFoundMeets({ meets: [{ ...good, source_url: link }] });
      if (!/^https:\/\//.test(link)) {
        assert.ok(source.some((p) => /source_url must be an https link/.test(p)), `source ${JSON.stringify(link)}`);
        if (link) assert.ok(flyer.some((p) => /flyer_url/.test(p)), `flyer ${JSON.stringify(link)}`);
      }
      return true;
    }),
    500
  );
});
