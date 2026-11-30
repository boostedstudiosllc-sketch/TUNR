// A little top-down car in a member's own colour and body shape (from their
// garage car's look), for maps: convoys and drive replays. Points up; rotate
// it to the heading. Returns SVG markup.

const SHAPES = {
  // [length, width, cabin start, cabin end] as fractions of a 24×40 box
  coupe: [34, 17, 0.38, 0.72],
  sedan: [37, 17, 0.32, 0.74],
  hatch: [32, 17, 0.32, 0.82],
  suv: [38, 19, 0.26, 0.86],
  truck: [40, 19, 0.24, 0.5],
};

const safeColor = (c) => (/^#[0-9A-Fa-f]{6}$/.test(String(c || "")) ? c : "#3CABFD");

export function carIconSvg({ color, body, size = 30 } = {}) {
  const [len, wid, c0, c1] = SHAPES[body] || SHAPES.sedan;
  const fill = safeColor(color);
  const x = (24 - wid) / 2;
  const y = (40 - len) / 2;
  const cab = (f) => y + len * f;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${(size * 24) / 40}" height="${size}" viewBox="0 0 24 40" aria-hidden="true">
<rect x="${x - 1.2}" y="${y + len * 0.12}" width="2.4" height="6" rx="1" fill="#111"/><rect x="${x + wid - 1.2}" y="${y + len * 0.12}" width="2.4" height="6" rx="1" fill="#111"/>
<rect x="${x - 1.2}" y="${y + len * 0.7}" width="2.4" height="6" rx="1" fill="#111"/><rect x="${x + wid - 1.2}" y="${y + len * 0.7}" width="2.4" height="6" rx="1" fill="#111"/>
<rect x="${x}" y="${y}" width="${wid}" height="${len}" rx="5" fill="${fill}" stroke="#0B0D10" stroke-width="1.4"/>
<rect x="${x + 2}" y="${cab(c0)}" width="${wid - 4}" height="${len * (c1 - c0)}" rx="3" fill="rgba(11,13,16,0.55)"/>
<rect x="${x + 2.5}" y="${y + 1.5}" width="3" height="1.6" rx="0.8" fill="#FEF9C3"/><rect x="${x + wid - 5.5}" y="${y + 1.5}" width="3" height="1.6" rx="0.8" fill="#FEF9C3"/>
<rect x="${x + 2.5}" y="${y + len - 3}" width="3" height="1.4" rx="0.7" fill="#EF4444"/><rect x="${x + wid - 5.5}" y="${y + len - 3}" width="3" height="1.4" rx="0.7" fill="#EF4444"/>
</svg>`;
}
