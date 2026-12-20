// Blurs license plates out of a car photo before a member saves it to their
// garage. The car spotter's AI says WHERE plates are (boxes on a 0-1000
// scale, api/_lib/carSpotter.js); the member can tap to blur any it missed.
// The blur is done here on the phone, so the saved photo never has a
// readable plate, and the original frame is never uploaded.

// Boxes are [ymin, xmin, ymax, xmax] on a 0-1000 scale.
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// A plate box as pixels on a w×h photo, grown by `pad` of its size on each
// side (the AI's boxes can be a little tight) and kept on the photo.
export function plateRect(box, w, h, pad = 0.2) {
  const [y0, x0, y1, x1] = box;
  const bw = ((x1 - x0) / 1000) * w;
  const bh = ((y1 - y0) / 1000) * h;
  const left = clamp((x0 / 1000) * w - bw * pad, 0, w);
  const top = clamp((y0 / 1000) * h - bh * pad, 0, h);
  const right = clamp((x1 / 1000) * w + bw * pad, 0, w);
  const bottom = clamp((y1 / 1000) * h + bh * pad, 0, h);
  // Whole pixels outward on every side (rounding the width alone could stop a pixel short).
  const x = Math.floor(left);
  const y = Math.floor(top);
  return { x, y, w: Math.ceil(right) - x, h: Math.ceil(bottom) - y };
}

// A tap at (fx, fy), as fractions of the photo's width and height, makes a
// plate-shaped box around it: a US plate is about 2:1, and about a fifth of
// the photo wide covers one on a car that fills the frame. `scale` makes it
// bigger or smaller for near or far cars.
export function tapBox(fx, fy, w, h, scale = 1) {
  const bw = clamp(0.2 * scale, 0.05, 0.6) * w;
  const bh = Math.min(bw / 2, 0.5 * h);
  const cx = clamp(fx, 0, 1) * w;
  const cy = clamp(fy, 0, 1) * h;
  const x0 = clamp(cx - bw / 2, 0, w - bw);
  const y0 = clamp(cy - bh / 2, 0, h - bh);
  return [Math.round((y0 / h) * 1000), Math.round((x0 / w) * 1000), Math.round(((y0 + bh) / h) * 1000), Math.round(((x0 + bw) / w) * 1000)];
}

// Whether a tap at (fx, fy) lands on a box (so tapping a blur removes it).
export function boxAt(boxes, fx, fy) {
  const y = fy * 1000;
  const x = fx * 1000;
  return boxes.findIndex(([y0, x0, y1, x1]) => y >= y0 && y <= y1 && x >= x0 && x <= x1);
}

// How big the blocks are for a w×h plate area: at most 5 across and 2 down,
// so no letter survives (each block is wider than two characters).
export function blockSize(w, h) {
  return Math.max(4, Math.ceil(Math.max(w / 5, h / 2)));
}

// The boxes for one photo (1-based, as the AI numbers them).
export const platesFor = (plates, photo) => (plates || []).filter((p) => p.photo === photo).map((p) => p.box);

// Draws the photo at `src` with every box covered by big blocks of the
// colours under it, and returns it as a JPEG File for the garage upload.
export async function blurPlates(src, boxes, { maxDim = 1600, quality = 0.86, name = "car.jpg" } = {}) {
  const img = await loadImage(src);
  const k = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * k);
  const h = Math.round(img.naturalHeight * k);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser can't edit photos.");
  ctx.drawImage(img, 0, 0, w, h);
  for (const box of boxes) pixelate(ctx, plateRect(box, w, h));
  const blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg", quality));
  if (!blob) throw new Error("This browser couldn't save the photo.");
  return new File([blob], name, { type: "image/jpeg" });
}

function pixelate(ctx, r) {
  if (r.w < 2 || r.h < 2) return;
  const size = blockSize(r.w, r.h);
  const cols = Math.max(1, Math.ceil(r.w / size));
  const rows = Math.max(1, Math.ceil(r.h / size));
  // Shrink the area to a few pixels, then draw those as solid blocks.
  const small = document.createElement("canvas");
  small.width = cols;
  small.height = rows;
  const s = small.getContext("2d");
  s.imageSmoothingEnabled = true;
  s.drawImage(ctx.canvas, r.x, r.y, r.w, r.h, 0, 0, cols, rows);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small, 0, 0, cols, rows, r.x, r.y, r.w, r.h);
  ctx.restore();
}

function loadImage(src) {
  return new Promise((done, fail) => {
    const img = new Image();
    img.onload = () => done(img);
    img.onerror = () => fail(new Error("Couldn't open that photo to blur the plate."));
    img.src = src;
  });
}
