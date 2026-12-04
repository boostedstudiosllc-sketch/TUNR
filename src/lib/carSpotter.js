// Car spotter (157): the network side. Photos are shrunk on the phone and
// sent straight to api/identify-car; TUNR never stores them. Words: carSpotterRules.js.
import { supabase } from "./supabase.js";
import { errorReason, withReason } from "./errors.js";
import { compressImage } from "./image.js";
import { spotError, MAX_PHOTO_BYTES } from "./carSpotterRules.js";

// A photo as { mime, data } (base64), about 1,280 px on its longest side.
export async function photoPart(file) {
  if (!file?.type?.startsWith("image/")) throw new Error("Pick a photo.");
  // Three photos have to fit in one request (about 4.5 MB): each is kept
  // under ~800 KB, shrinking harder when a photo is very detailed.
  let small;
  try {
    for (const [maxDim, quality] of [[1280, 0.8], [1024, 0.7], [800, 0.6]]) {
      small = await compressImage(file, { maxDim, quality });
      if (small.size <= 800 * 1024) break;
    }
  } catch (e) {
    throw new Error(withReason("Couldn't shrink that photo.", e));
  }
  if (small.size > MAX_PHOTO_BYTES) throw new Error("That photo is too big to check. Try a screenshot of it, or another photo.");
  // A photo the phone couldn't shrink (HEIC on some browsers, GIF) is kept as
  // it was; the check only reads JPEG, PNG and WebP.
  if (!["image/jpeg", "image/png", "image/webp"].includes(small.type)) throw new Error("TUNR can't read that kind of photo. Try a JPEG or PNG, or a screenshot of it.");
  const mime = small.type;
  const data = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] || "");
    r.onerror = () => reject(new Error(`Couldn't read that photo. (${errorReason(r.error)})`));
    r.readAsDataURL(small);
  });
  return { mime, data, preview: URL.createObjectURL(small) };
}

// parts: [{ mime, data }] (1-3, the same car). → the car
export async function identifyCar(parts) {
  const { data: s } = await supabase.auth.getSession();
  const token = s?.session?.access_token;
  if (!token) throw new Error(spotError("not_signed_in"));
  let r, res;
  try {
    r = await fetch("/api/identify-car", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ images: parts.map(({ mime, data }) => ({ mime, data })) }),
    });
    res = await r.json().catch(() => ({}));
  } catch (e) {
    throw new Error(`Couldn't reach TUNR. (${errorReason(e)})`);
  }
  if (!r.ok || !res.car) {
    const message = spotError(res?.error || `status_${r.status}`);
    // The technical side (Gemini's or the database's words) goes to the admins' app error log.
    if (r.status >= 500 || !res?.error) errorReason(`car spotter: ${res?.error || "no answer"}, status ${r.status}${res?.detail ? ` (${res.detail})` : ""}`, message);
    throw new Error(message);
  }
  return res.car;
}
