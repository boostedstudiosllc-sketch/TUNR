// Links that come from people or other sites (a meet's Instagram link, a
// perk's offer page, a scraped source) before they go into an href or
// window.open. Only web links (http, https) are let through: a javascript:
// or data: link would run inside TUNR for whoever taps it. Same rule as the
// database's web_link_ok (176_safe_links.sql).
//
// webLink("instagram.com/p/abc")   → "https://instagram.com/p/abc"
// webLink("javascript:alert(1)")   → null
export function webLink(value) {
  const v = String(value ?? "").trim();
  if (!v || v.length > 1000 || /[\s<>"\\]/.test(v)) return null;
  // A scheme other than http(s) ("javascript:", "data:", "mailto:") is refused;
  // no scheme at all ("instagram.com/p/…") is read as https.
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(v) && !/^[^:/?#]+\.[^:/?#]+:\d+(\/|$)/.test(v);
  if (hasScheme && !/^https?:\/\//i.test(v)) return null;
  let url;
  try {
    url = new URL(hasScheme ? v : `https://${v.replace(/^\/+/, "")}`);
  } catch (e) {
    return null; // not a link at all (e.message is only "Invalid URL")
  }
  if (!/^https?:$/.test(url.protocol) || !url.hostname.includes(".")) return null;
  return url.href;
}
