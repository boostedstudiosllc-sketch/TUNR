import { createHmac } from 'node:crypto'
import { HOUR, HttpError, MINUTE } from './util.js'

/** Sliding-window limits kept in SQLite, so a restart does not reset them. Keys are stored scrambled. */
export function createLimits(db, now) {
  const { value: salt } = db.get("SELECT value FROM meta WHERE key = 'salt'")
  const scramble = (text) => createHmac('sha256', salt).update(text).digest('base64url')

  /** Takes one slot from every rule, or none and returns the first rule that is full. */
  function take(rules) {
    const time = now()
    const keyed = rules.map((rule) => ({ ...rule, hashed: scramble(rule.key) }))
    const full = keyed.find((r) =>
      db.get('SELECT count(*) AS n FROM hits WHERE key = ? AND at > ?', r.hashed, time - r.window).n >= r.max)
    if (!full) for (const r of keyed) db.run('INSERT INTO hits VALUES (?, ?)', r.hashed, time)
    return full
  }

  return {
    take,
    phoneKey: (number) => scramble(`phone:${number}`),
    enforce(rules) {
      const full = take(rules)
      if (full) throw new HttpError(429, 'rate_limited', `${full.message} Try again within ${full.window > HOUR ? `${full.window / HOUR} hours` : `${full.window / MINUTE} minutes`}.`)
    },
    /** A stand-in for an IP address. IPv6 users own a whole /64, so that counts as one. */
    ipKey: (ip) => scramble(`ip:${ip.includes(':') ? ipv6Prefix(ip) : ip}`),
  }
}

function ipv6Prefix(ip) {
  const [head, tail] = ip.split('%')[0].split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const full = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right]
  return full.slice(0, 4).map((part) => parseInt(part, 16)).join(':')
}
