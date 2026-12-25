import { MINUTE } from './util.js'

const clocks = new Map()

/** The official spelling of a time zone name, or null if there is no such zone. */
export function timezoneName(name) {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: String(name) }).resolvedOptions().timeZone
  } catch {
    return null // quiet: the caller turns null into a message about the field
  }
}

function localTime(at, timeZone) {
  if (!clocks.has(timeZone)) {
    clocks.set(timeZone, new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }))
  }
  return clocks.get(timeZone).format(at)
}

function isQuiet(at, { quiet_start: start, quiet_end: end, timezone }) {
  if (!start || !end || start === end) return false
  const time = localTime(at, timezone) // "HH:MM" compares correctly as text
  return start < end ? time >= start && time < end : time >= start || time < end
}

/** `at`, or the end of the quiet hours it falls in. Walks real minutes, so clock changes need no special case. */
export function afterQuiet(at, user) {
  while (isQuiet(at, user)) at = (Math.floor(at / MINUTE) + 1) * MINUTE
  return at
}
