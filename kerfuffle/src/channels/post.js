import { SendError } from '../util.js'

export const TIMEOUT = 10_000
export const STOPPED = 'This number replied STOP, so it gets no texts or calls. Its owner can text START to undo that, then connect it again.'

/** POSTs to a provider. Resolves only if it accepted; never follows redirects. `who` names it in errors. */
export async function post(io, who, url, { headers = {}, body, json, webhook = false, stopCode }) {
  if (json) {
    body = JSON.stringify(json)
    headers = { 'content-type': 'application/json', ...headers }
  }
  let res
  try {
    res = await io.fetch(url, { method: 'POST', headers, body, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT) })
  } catch (e) {
    throw new SendError(e.name === 'TimeoutError' ? `${who} took too long to answer.` : `Couldn't reach ${who}.`, { retry: true })
  }
  if (res.ok) return void (await res.body?.cancel())
  const answer = await res.json().catch(() => null) // quiet: an unreadable error body leaves us the status code
  if (stopCode && answer?.code === stopCode) {
    throw new SendError(STOPPED, { gone: true })
  }
  if (webhook && (res.status === 404 || res.status === 410)) {
    throw new SendError(`${who} says this connection no longer exists. Connect it again.`, { gone: true })
  }
  throw new SendError(`${who} refused it (error ${res.status}).`, { retry: res.status >= 500 || [408, 429].includes(res.status) })
}

export const plainText = (msg) => `${msg.title}\n${msg.body}${msg.link ? `\n\nGot it: ${msg.link}` : ''}`

/** A parsed https address with no port or sign-in details, or null. Callers must still check the host. */
export function httpsUrl(value) {
  const url = typeof value === 'string' ? URL.parse(value.trim()) : null
  return url?.protocol === 'https:' && !url.port && !url.username && !url.password ? url : null
}

/** A webhook URL on one exact host and path, rebuilt from its parts so nothing else survives. */
export function webhookUrl(value, hosts, path) {
  const url = httpsUrl(value)
  return url && hosts.includes(url.hostname) && path.test(url.pathname) ? `https://${url.hostname}${url.pathname}` : null
}
