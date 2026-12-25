import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { escapeHtml, HttpError, log } from './util.js'

const MAX_BODY = 16 * 1024
const PUBLIC = join(import.meta.dirname, '..', 'public')
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
}
const HEADERS = {
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; "
    + "manifest-src 'self'; worker-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'same-origin', // our links carry tokens, so other sites never see them
  'cross-origin-opener-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
}

/**
 * Routes are `['POST /api/k/:token', handler]`. A handler gets
 * `{params, query, body, headers, ip, cookie, setCookie}` and returns the JSON for a 200, or
 * `{status, json}`, `{xml}` or `{page, status, vars}`.
 */
export function createHandler({ routes, appUrl, production, trustProxy }) {
  const table = routes.map(([route, handler]) => {
    const [method, path] = route.split(' ')
    const pattern = new RegExp(`^${path.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`)
    return { method, handler, pattern, fromTwilio: path.startsWith('/twilio/') }
  })
  const cookieName = production ? '__Host-session' : 'session'
  const cookiePattern = new RegExp(`(?:^|;\\s*)${cookieName}=([\\w-]+)`)

  return async function handle(req, res) {
    for (const [name, value] of Object.entries(HEADERS)) res.setHeader(name, value)
    if (production) res.setHeader('strict-transport-security', 'max-age=31536000')
    try {
      const { pathname: path, searchParams: query } = parseUrl(req.url)
      const method = req.method === 'HEAD' ? 'GET' : req.method
      const route = table.find((r) => r.method === method && r.pattern.test(path))
      if (!route) {
        if (path.startsWith('/api/')) throw new HttpError(404, 'not_found', 'There is nothing at this address.')
        if (method !== 'GET') throw new HttpError(405, 'wrong_method', 'This address can only be read.')
        return await sendFile(req, res, { page: decode(path), vars: { APP_URL: appUrl } })
      }
      // Twilio cannot send our Origin or JSON; its routes check a secret token in the address or a signature.
      if (method !== 'GET' && !route.fromTwilio) checkWrite(req)
      const { groups = {} } = route.pattern.exec(path)
      const result = await route.handler({
        params: Object.fromEntries(Object.entries(groups).map(([key, value]) => [key, decode(value)])),
        query,
        body: method === 'GET' ? {} : await readBody(req, route.fromTwilio),
        headers: req.headers,
        ip: clientIp(req, trustProxy),
        cookie: cookiePattern.exec(req.headers.cookie)?.[1],
        setCookie: (value, maxAge) => res.setHeader('set-cookie',
          `${cookieName}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${production ? '; Secure' : ''}`),
      })
      if (result.page) return await sendFile(req, res, { ...result, vars: { APP_URL: appUrl, ...result.vars }, isPrivate: true })
      if (result.xml) return send(res, 200, 'text/xml', result.xml)
      return sendJson(res, result.json ? result.status : 200, result.json ?? result)
    } catch (e) {
      if (res.headersSent) return res.destroy()
      if (e instanceof HttpError) {
        if (e.status === 413) res.setHeader('connection', 'close')
        return sendJson(res, e.status, { error: { code: e.code, message: e.message } })
      }
      if (req.destroyed && !req.complete) return // the visitor hung up mid-request
      log('request_crashed', { method: req.method, error: e.name, at: e.stack?.split('\n').slice(1, 4).map((line) => line.trim()) })
      sendJson(res, 500, { error: { code: 'server_error', message: 'Our server hit a problem. Try again in a minute.' } })
    }
  }

  /** Stops other sites acting for a signed-in visitor: browsers always send Origin on writes. */
  function checkWrite(req) {
    if (req.headers.origin !== appUrl) {
      throw new HttpError(403, 'wrong_origin', `This request came from a different address. Open ${appUrl} and try again.`)
    }
    if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      throw new HttpError(415, 'not_json', 'This request must be sent as JSON.')
    }
  }
}

const badAddress = () => new HttpError(400, 'bad_address', 'This address is not written correctly.')

function parseUrl(text) {
  const url = text.startsWith('/') && URL.parse(`http://x${text}`)
  if (!url) throw badAddress()
  return url
}

function decode(text) {
  try {
    return decodeURIComponent(text)
  } catch {
    throw badAddress()
  }
}

async function readBody(req, isForm) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY) throw new HttpError(413, 'too_large', 'This request is too large. The limit is 16 KB.')
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString()
  if (isForm) return Object.fromEntries(new URLSearchParams(text))
  try {
    const body = text ? JSON.parse(text) : {}
    if (body && typeof body === 'object' && !Array.isArray(body)) return body
  } catch {
    // quiet: answered below, like JSON of the wrong shape
  }
  throw new HttpError(400, 'bad_json', 'This request is not a valid JSON object.')
}

/** The visitor's address. `hops` is how many of our own proxies append to X-Forwarded-For; anything further left is hearsay. */
export function clientIp(req, hops) {
  const forwarded = (req.headers['x-forwarded-for'] ?? '').split(',').map((ip) => ip.trim()).filter(Boolean)
  const chain = [...forwarded, req.socket.remoteAddress ?? '']
  return chain[Math.max(0, chain.length - 1 - hops)].replace(/^::ffff:/, '')
}

/** Serves public/. `/x` means x.html. HTML may contain {{NAME}}-style placeholders, filled from `vars` and escaped. */
async function sendFile(req, res, { page: path, vars, status = 200, isPrivate = false }) {
  if (path === '/') path = '/index.html'
  if (!extname(path)) path += '.html'
  // Every segment must start with a plain character, which rules out "..", dotfiles and backslashes.
  const servable = extname(path) in TYPES && /^(\/[\w-][\w.-]*)+$/.test(path)
  let content = servable ? await readPublic(path) : null
  if (!content) {
    [path, status] = ['/404.html', 404]
    content = await readPublic(path) ?? Buffer.from('There is nothing at this address.')
  }
  if (path.endsWith('.html')) {
    content = Buffer.from(content.toString().replace(/\{\{([A-Z_]+)\}\}/g, (all, name) => (name in vars ? escapeHtml(vars[name]) : all)))
  }
  if (isPrivate) {
    res.setHeader('cache-control', 'no-store')
    res.setHeader('x-robots-tag', 'noindex') // links to people are for sharing, not for search engines
  } else {
    const etag = `"${createHash('sha256').update(content).digest('base64url').slice(0, 22)}"`
    res.setHeader('cache-control', path.startsWith('/fonts/') ? 'public, max-age=2592000' : 'no-cache')
    res.setHeader('etag', etag)
    if (status === 200 && req.headers['if-none-match'] === etag) return res.writeHead(304).end()
  }
  res.writeHead(status, { 'content-type': TYPES[extname(path)], 'content-length': content.length }).end(content)
}

async function readPublic(path) {
  try {
    return await readFile(join(PUBLIC, path))
  } catch (e) {
    if (['ENOENT', 'EISDIR', 'ENOTDIR'].includes(e.code)) return null
    throw e
  }
}

function send(res, status, type, text) {
  res.setHeader('cache-control', 'no-store')
  res.writeHead(status, { 'content-type': type, 'content-length': Buffer.byteLength(text) }).end(text)
}

const sendJson = (res, status, json) => send(res, status, 'application/json', JSON.stringify(json))
