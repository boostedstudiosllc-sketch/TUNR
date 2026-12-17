// POST /api/identify-car  { images: [{ mime, data }] }  (Authorization: Bearer <session>)
//
// What car is in these 1-3 photos (the same car from different angles), with
// Google Gemini (api/_lib/carSpotter.js). The photos come straight from the
// phone (shrunk there to about 1,280 px) and are never stored. Each check is
// counted as the caller first (start_car_id), so the per-account limit
// applies before anything is spent.
//
// → 200 { car }  ·  400 bad_request | bad_image  ·  401 not_signed_in  ·  403 unconfirmed
//   429 rate_limited  ·  422 unreadable  ·  503 busy | not_configured  ·  502 ai_failed | bad_key | no_model | log_failed

import { identifyCarWithGemini, normalizeCarId } from "../_lib/carSpotter.js";
import { DEFAULT_MODEL } from "../_lib/gemini.js";
import { MAX_PHOTO_BYTES } from "../../src/lib/carSpotterRules.js";

const TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_SIDE = 4096; // pixels; the phone sends about 1,280

// What the bytes really are and how big the picture is: { mime, width, height } or null.
// Gemini bills by picture size, so a tiny file can't claim to be 30,000 px wide.
export function imageInfo(buf) {
  if (buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47 && buf.toString("latin1", 12, 16) === "IHDR")
    return { mime: "image/png", width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  if (buf.length >= 30 && buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP") {
    const kind = buf.toString("latin1", 12, 16);
    if (kind === "VP8 ") return { mime: "image/webp", width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    if (kind === "VP8L" && buf[20] === 0x2f) {
      const [a, b, c, d] = [buf[21], buf[22], buf[23], buf[24]];
      return { mime: "image/webp", width: 1 + (((b & 0x3f) << 8) | a), height: 1 + (((d & 0x0f) << 10) | (c << 2) | ((b & 0xc0) >> 6)) };
    }
    if (kind === "VP8X") return { mime: "image/webp", width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
    return null;
  }
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    // Walk the markers to the frame header (SOF0-15, not DHT/JPG/DAC).
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) return null;
      const m = buf[i + 1];
      if (m === 0xff) {
        i += 1;
        continue;
      }
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
        i += 2;
        continue;
      }
      if (m === 0xd9 || m === 0xda) return null; // image data before any size
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc)
        return { mime: "image/jpeg", width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
      i += 2 + buf.readUInt16BE(i + 2);
    }
  }
  return null;
}

// The photos in a request, checked: [{ mime, data }] or null. The type comes
// from the bytes (a label can lie); anything that isn't a JPEG, PNG or WebP of
// a sane size is turned away before it's counted or sent to Gemini.
export function readImages(body) {
  const list = Array.isArray(body?.images) ? body.images : null;
  if (!list || list.length < 1 || list.length > 3) return null;
  const out = [];
  for (const i of list) {
    const label = typeof i?.mime === "string" ? i.mime.toLowerCase() : "";
    const data = typeof i?.data === "string" ? i.data : "";
    if (!TYPES.includes(label) || !data || data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return null;
    if (Math.floor((data.length * 3) / 4) > MAX_PHOTO_BYTES) return null;
    const info = imageInfo(Buffer.from(data, "base64"));
    if (!info || !info.width || !info.height || info.width > MAX_SIDE || info.height > MAX_SIDE) return null;
    out.push({ mime: info.mime, data });
  }
  return out;
}

export function createHandler({ env = process.env, fetchImpl = fetch } = {}) {
  return async function handler(req, res) {
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return res.status(405).json({ error: "method_not_allowed" });
    }
    const supabaseUrl = (env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
    const anonKey = env.VITE_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !anonKey || !env.GEMINI_API_KEY) return res.status(503).json({ error: "not_configured" });

    const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    if (!token) return res.status(401).json({ error: "not_signed_in" });
    const body = typeof req.body === "string" ? safeJson(req.body) : req.body || {};
    if (!Array.isArray(body?.images)) return res.status(400).json({ error: "bad_request" });
    const images = readImages(body);
    if (!images) return res.status(400).json({ error: "bad_image" });

    // Counted as the caller (their limit) before Gemini is called.
    const start = await fetchImpl(`${supabaseUrl}/rest/v1/rpc/start_car_id`, {
      method: "POST",
      headers: { apikey: anonKey, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_images: images.length }),
    }).catch((e) => ({ ok: false, status: 0, json: async () => ({ message: String(e?.message || e) }) }));
    const s = await start.json().catch(() => null);
    if (start.status === 401) return res.status(401).json({ error: "not_signed_in" });
    if (!start.ok) return res.status(502).json({ error: "log_failed", detail: s?.message || `status ${start.status}` });
    if (s?.status !== "ok") {
      const code = { not_signed_in: 401, unconfirmed: 403, rate_limited: 429 }[s?.status] || 400;
      return res.status(code).json({ error: s?.status || "bad_request" });
    }

    const r = await identifyCarWithGemini({ apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL || DEFAULT_MODEL, images, fetchImpl });
    if (r.error) {
      const status = { busy: 503, unreadable: 422 }[r.error] || 502;
      return res.status(status).json({ error: r.error, detail: r.detail || null });
    }
    return res.status(200).json({ car: normalizeCarId(r.result, images.length) });
  };
}

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch (e) {
    return null; // quiet: a broken body is answered as bad_request
  }
}

export default createHandler();
