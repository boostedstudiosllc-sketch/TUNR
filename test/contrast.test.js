import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// WCAG contrast between two #rrggbb colours.
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

const css = readFileSync(new URL("../src/theme.css", import.meta.url), "utf8");
const [dark, light] = css.split(':root[data-theme="light"]');
const value = (block, name) => block.match(new RegExp(`--n-${name}: (#[0-9a-f]{6});`))?.[1];

test("dim grey text is readable (WCAG AA, 4.5:1) on the page and raised cards, in both themes", () => {
  for (const grey of ["555555", "666666", "888888"]) {
    const d = value(dark, grey);
    const l = value(light, grey);
    assert.ok(d && l, `--n-${grey} is in theme.css`);
    for (const bg of [value(dark, "0a0a0a"), value(dark, "141414")]) assert.ok(ratio(d, bg) >= 4.5, `dark ${grey} (${d}) on ${bg}: ${ratio(d, bg).toFixed(2)}`);
    for (const bg of [value(light, "0a0a0a"), "#ffffff"]) assert.ok(ratio(l, bg) >= 4.5, `light ${grey} (${l}) on ${bg}: ${ratio(l, bg).toFixed(2)}`);
  }
});

test("dim text stays dimmer than ordinary grey text, so 'done' and 'off' states still look it", () => {
  assert.ok(lum(value(dark, "555555")) < lum(value(dark, "888888")));
  assert.ok(lum(value(dark, "666666")) < lum(value(dark, "888888")));
});
