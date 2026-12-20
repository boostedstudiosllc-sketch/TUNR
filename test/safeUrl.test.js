import { test } from "node:test";
import assert from "node:assert/strict";
import { webLink } from "../src/lib/safeUrl.js";

test("web links are kept", () => {
  assert.equal(webLink("https://www.instagram.com/p/C0abc123/"), "https://www.instagram.com/p/C0abc123/");
  assert.equal(webLink("http://oldsite.example/meet?a=1#x"), "http://oldsite.example/meet?a=1#x");
  assert.equal(webLink("  https://shop.example/tunr  "), "https://shop.example/tunr");
  assert.equal(webLink("HTTPS://Shop.Example/Tunr"), "https://shop.example/Tunr");
});

test("a link typed without https:// gets it", () => {
  assert.equal(webLink("instagram.com/p/abc"), "https://instagram.com/p/abc");
  assert.equal(webLink("www.site.example"), "https://www.site.example/");
  assert.equal(webLink("site.example:8080/x"), "https://site.example:8080/x");
});

test("anything that could run code or isn't a web link is refused", () => {
  for (const bad of [
    "javascript:alert(document.cookie)",
    "JavaScript:alert(1)",
    " javascript:alert(1)",
    "java\tscript:alert(1)",
    "javascript&colon;alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==",
    "vbscript:msgbox(1)",
    "mailto:someone@example.com",
    "file:///etc/passwd",
    'https://x.example/" onmouseover="alert(1)',
    "https://x.example/<script>",
    "https://x.example/a b",
    "https://",
    "localhost",
    "",
    null,
    undefined,
  ]) {
    assert.equal(webLink(bad), null, String(bad));
  }
});

test("pages that show outside links pass them through webLink", async () => {
  const { readFile } = await import("node:fs/promises");
  // Each of these shows a link someone else wrote (a member, a host, an admin
  // or a scraped page) as an href.
  const files = {
    "src/components/MeetDetail.jsx": /webLink\(event\.sourceUrl\)/,
    "src/components/PerksTab.jsx": /webLink\(perk\.url\)/,
    "src/components/GuessCar.jsx": /webLink\(url\)/,
    "src/components/GuessCarAdmin.jsx": /webLink\(r\.source_url\)/,
    "src/components/FoundMeetsAdmin.jsx": /webLink\(f\.source_url\)/,
    "src/components/InstagramImportAdmin.jsx": /webLink\(p\.permalink\)/,
    "src/components/BoostedStudios.jsx": /webLink\(b\.website\)/,
    "src/components/ClubView.jsx": /webLink\(club\.website\)/,
    "src/components/SubmitMeet.jsx": /webLink\(draft\.igLink\)/,
  };
  for (const [file, uses] of Object.entries(files)) {
    const src = await readFile(new URL(`../${file}`, import.meta.url), "utf8");
    assert.match(src, uses, `${file} should check its outside link with webLink`);
  }
});
