import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

/** The product's name everywhere the server says it. Pages in public/ have their own copy. */
export const PRODUCT = 'Kerfuffle'

export const MINUTE = 60_000
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

/** An error the person sees: `message` states the cause in plain words. */
export class HttpError extends Error {
  constructor(status, code, message) {
    super(message)
    Object.assign(this, { status, code })
  }
}

/** A channel refused or failed. `message` is shown to people, so it never contains a target. */
export class SendError extends Error {
  constructor(message, { retry = false, gone = false } = {}) {
    super(message)
    Object.assign(this, { retry, gone })
  }
}

/** Text from a JSON field. Anything that is not text or a number becomes '', so it fails the check that follows. */
export const asText = (value) => (typeof value === 'string' || typeof value === 'number' ? String(value) : '')

export const newToken = () => randomBytes(32).toString('base64url')
export const newId = () => randomBytes(12).toString('base64url')
export const hash = (value) => createHash('sha256').update(String(value)).digest('hex')
export const matchesHash = (value, stored) =>
  Boolean(stored) && timingSafeEqual(Buffer.from(hash(value)), Buffer.from(stored))

export const escapeHtml = (text) =>
  String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

// Control characters, zero-width and text-direction tricks that could disguise a name or link.
const INVISIBLE = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b\u200e\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g

/** Trimmed, safe-to-relay text, or an HttpError that names the field and the limit. */
export function cleanText(value, field, max, { lines = false, optional = false } = {}) {
  let text = typeof value === 'string' ? value.replace(/\r\n?/g, '\n').replace(INVISIBLE, '') : ''
  text = (lines ? text : text.replace(/\n/g, ' ')).trim()
  if (!text && optional) return null
  if (!text) throw new HttpError(400, 'missing_field', `Your ${field} is empty.`)
  const length = [...text].length
  if (length > max) throw new HttpError(400, 'too_long', `Your ${field} is ${length} characters. The limit is ${max}.`)
  return text
}

const LOOKALIKE = { i: 'l', 1: 'l', '|': 'l', 3: 'e', е: 'e', ε: 'e', к: 'k', κ: 'k', υ: 'u', г: 'r' }
const fold = (text) => text.normalize('NFKD').toLowerCase().replace(/[i1|3еεкκυг]/g, (c) => LOOKALIKE[c]).replace(/[^\p{L}\p{N}]/gu, '')

/** Whether a name could pass for the product itself, whatever its case, spacing, punctuation or lookalike letters. */
export const looksLikeUs = (name) => fold(name).includes(fold(PRODUCT))

/** One JSON line per event. Callers pass types and codes only: never tokens, targets or message text. */
export function log(event, fields = {}) {
  if (process.env.LOG === 'off') return
  console.log(JSON.stringify({ at: new Date().toISOString(), event, ...fields }))
}
