// Where the server fetches TUNR's own built index.html from (the share pages:
// /hosts, /join, /meets, /m/:slug).
//
// The page's address comes from the request (requestOrigin in seo.js), and a
// request can carry a forged X-Forwarded-Host. Fetching from that would let
// anyone point the server at another site (or an internal address like
// 169.254.169.254) and have that site's page served, and cached, as TUNR's.
// So the fetch only goes to an address TUNR knows is its own: SITE_URL,
// Vercel's own names for this deployment (VERCEL_URL, VERCEL_BRANCH_URL,
// VERCEL_PROJECT_PRODUCTION_URL), the home address, or localhost while
// developing. Anything else is fetched from SITE_URL or the home address.

export const HOME_ORIGIN = "https://tunr-gules.vercel.app";

const hostOf = (value) => {
  const v = String(value || "").trim();
  if (!v) return "";
  try {
    return new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`).host.toLowerCase();
  } catch {
    return "";
  }
};

export function pageSource(origin, env = process.env) {
  const fallback = hostOf(env.SITE_URL) ? `https://${hostOf(env.SITE_URL)}` : HOME_ORIGIN;
  let url;
  try {
    url = new URL(String(origin || ""));
  } catch {
    return fallback;
  }
  const host = url.host.toLowerCase();
  if (url.protocol === "http:" && /^(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(host)) return `http://${host}`;
  if (url.protocol !== "https:") return fallback;
  const own = new Set(
    [HOME_ORIGIN, env.SITE_URL, env.VERCEL_URL, env.VERCEL_BRANCH_URL, env.VERCEL_PROJECT_PRODUCTION_URL].map(hostOf).filter(Boolean)
  );
  return own.has(host) ? `https://${host}` : fallback;
}
