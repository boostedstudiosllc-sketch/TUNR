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

const TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 1.5 * 1024 * 1024; // each photo, after the phone shrinks it

// The photos in a request, checked: [{ mime, data }] or null.
export function readImages(body) {
  const list = Array.isArray(body?.images) ? body.images : null;
  if (!list || list.length < 1 || list.length > 3) return null;
  const out = [];
  for (const i of list) {
    const mime = typeof i?.mime === "string" ? i.mime.toLowerCase() : "";
    const data = typeof i?.data === "string" ? i.data : "";
    if (!TYPES.includes(mime) || !data || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return null;
    if (Math.floor((data.length * 3) / 4) > MAX_BYTES) return null;
    out.push({ mime, data });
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
    });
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
    return res.status(200).json({ car: normalizeCarId(r.result) });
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
