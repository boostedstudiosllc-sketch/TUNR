import { afterQuiet } from './quiet.js'
import { hash, log, MINUTE, newToken, PRODUCT, SendError } from './util.js'

export const LOUDNESS = ['nudge', 'fuss', 'kerfuffle']
const FUSS_GAP = MINUTE
const REPEAT_AFTER = 5 * MINUTE
const RETRY_AFTER = [15_000, MINUTE] // two retries, so three attempts in all
const LEASE = MINUTE // longer than any send can take
const LATE = 30_000
const MAX_IN_FLIGHT = 25

/**
 * Whether a receiver blocked a sender: SQL taking receiver, sender (or null), connection, sender. An account is blocked
 * by name; a guest, or an account since deleted, by connection, and then so is anyone who signs up from there.
 */
export const blockedBy = (receiver, sender, ip) =>
  `SELECT 1 FROM blocks WHERE user_id = ${receiver} AND (sender_id = ${sender} OR (ip_key = ${ip} AND (sender_id IS NULL OR ${sender} IS NULL)))`

/** The rows a message becomes. Each step is pushed past quiet hours before the next is counted from it. */
export function plan(user, channels, loudness, now) {
  const start = afterQuiet(now, user)
  const row = (channel, round, wanted) => {
    const due = afterQuiet(wanted, user)
    return { channel, round, due, reason: start > now || due > wanted ? 'quiet_hours' : null }
  }
  if (loudness === 'nudge') return [row(channels[0], 1, start)]
  if (loudness === 'fuss') {
    let previous
    return channels.map((channel) => (previous = row(channel, 1, previous ? previous.due + FUSS_GAP : start)))
  }
  return [1, 2].flatMap((round) => channels.map((channel) => row(channel, round, start + (round - 1) * REPEAT_AFTER)))
}

/**
 * Rows in `deliveries` are the queue. A row is claimed (waiting -> sending) before the provider is
 * called and settled after. If the process dies in between, the claim expires after LEASE and the row
 * is sent again. So delivery is at least once: after a crash or a timeout the receiver may get a
 * second copy, because no provider here lets us ask whether the first one arrived.
 */
export function createDelivery({ db, channels, appUrl, now }) {
  const inFlight = new Set()
  let timer

  function enqueue(messageId, rows) {
    for (const { channel, round, due, reason } of rows) {
      db.run('INSERT INTO deliveries (message_id, channel_id, type, round, due_at, changed_at, reason) VALUES (?, ?, ?, ?, ?, ?, ?)',
        messageId, channel.id, channel.type, round, due, now(), reason)
    }
  }

  /** "Got it". Safe to repeat: the first ack time and the first reply stick. */
  function ack(messageId, reply) {
    return db.tx(() => {
      cancel('message_id = ?', messageId, null)
      return db.get(`UPDATE messages SET acked_at = coalesce(acked_at, ?), reply = coalesce(reply, ?)
        WHERE id = ? RETURNING acked_at, reply`, now(), reply, messageId)
    })
  }

  /** Cancels waiting rows. `where` is always a literal from our own code. */
  function cancel(where, value, reason) {
    db.run(`UPDATE deliveries SET state = 'cancelled', changed_at = ?, reason = ? WHERE state = 'waiting' AND ${where}`, now(), reason, value)
  }

  /** Moves everything a message still has waiting by the same amount, so its spacing survives. */
  const shift = (messageId, by, reason) =>
    db.run("UPDATE deliveries SET due_at = due_at + ?, reason = coalesce(?, reason) WHERE state = 'waiting' AND message_id = ?", by, reason, messageId)

  function claim() {
    const time = now()
    const expired = time - LEASE
    db.run(`UPDATE deliveries SET state = 'failed', changed_at = ?, reason = 'Our server stopped while sending.'
      WHERE state = 'sending' AND changed_at <= ? AND attempts > ?`, time, expired, RETRY_AFTER.length)
    db.run("UPDATE deliveries SET state = 'waiting', changed_at = ? WHERE state = 'sending' AND changed_at <= ?", time, expired)

    // After downtime, pick up where each message left off rather than firing every step at once.
    for (const late of db.all(`SELECT message_id, min(due_at) AS due FROM deliveries
      WHERE state = 'waiting' AND due_at < ? GROUP BY message_id`, time - LATE)) shift(late.message_id, time - late.due, null)

    const due = db.all(`SELECT d.id, d.message_id, d.type, d.attempts, c.id AS channel_id, c.target, c.verified_at,
        m.from_name, m.body, m.sender_id, s.handle AS from_handle, m.acked_at, u.quiet_start, u.quiet_end, u.timezone, u.paused, u.guests_may_use_paid, u.email AS owner,
        EXISTS (${blockedBy('m.receiver_id', 'm.sender_id', 'm.ip_key')}) AS blocked
      FROM deliveries d JOIN messages m ON m.id = d.message_id JOIN users u ON u.id = m.receiver_id
      LEFT JOIN users s ON s.id = m.sender_id LEFT JOIN channels c ON c.id = d.channel_id
      WHERE d.state = 'waiting' AND d.due_at <= ? ORDER BY d.due_at, d.id LIMIT ?`, time, MAX_IN_FLIGHT - inFlight.size)

    // Checked again here, because a row that was already being sent when the owner said no comes back for its retry.
    // Text or null means cancel, with or without a reason; undefined means send.
    const refusal = (row) => {
      if (row.acked_at || row.blocked) return null
      if (row.paused) return 'This page was paused.'
      if (!row.verified_at) return 'This channel was disconnected.'
      if (!row.sender_id && !row.guests_may_use_paid && channels.isPaid(row.type)) return 'This channel is closed to guests.'
      return undefined
    }

    const held = new Set()
    return due.filter((row) => {
      const no = refusal(row)
      if (no !== undefined) {
        cancel('id = ?', row.id, no)
        return false
      }
      if (held.has(row.message_id)) return false
      const later = afterQuiet(time, row)
      if (later > time) {
        held.add(row.message_id)
        shift(row.message_id, later - time, 'quiet_hours')
        return false
      }
      row.attempts += 1
      row.token = newToken()
      db.run('INSERT INTO ack_links VALUES (?, ?)', hash(row.token), row.message_id)
      db.run("UPDATE deliveries SET state = 'sending', attempts = ?, changed_at = ?, reason = NULL WHERE id = ?", row.attempts, time, row.id)
      return true
    })
  }

  async function deliver(row) {
    // Someone signed in but without a page yet typed this name, just as a guest does.
    const from = row.from_handle ? row.from_name : `${row.from_name} (guest)`
    let error
    try {
      await channels.dispatch(row, {
        title: `${from} via ${PRODUCT}`, body: row.body, token: row.token, link: `${appUrl}/k/${row.token}`, tag: row.message_id,
      })
    } catch (e) {
      error = e // always a SendError
    }
    db.tx(() => settle(row, error))
  }

  function settle(row, error) {
    const finish = (state, reason, due) =>
      db.run(`UPDATE deliveries SET state = ?, reason = ?, changed_at = ?, due_at = coalesce(?, due_at)
        WHERE id = ? AND state = 'sending' AND attempts = ?`, state, reason, now(), due ?? null, row.id, row.attempts)

    if (!error) {
      finish('sent', null)
      db.run('UPDATE channels SET problem = NULL WHERE id = ? AND problem IS NOT NULL', row.channel_id)
      return
    }
    log('send_failed', { type: row.type, attempt: row.attempts, reason: error.message })
    const message = db.get('SELECT acked_at FROM messages WHERE id = ?', row.message_id)
    if (!message || message.acked_at) return finish('cancelled', null)
    if (error.retry && row.attempts <= RETRY_AFTER.length) {
      return finish('waiting', error.message, now() + RETRY_AFTER[row.attempts - 1])
    }
    finish('failed', error.message)
    channels.markProblem(row.channel_id, error)
  }

  /** Claims what is due and starts sending it. Resolves when those sends have settled. */
  function tick() {
    if (inFlight.size >= MAX_IN_FLIGHT) return Promise.resolve()
    const jobs = db.tx(claim).map((row) => {
      const job = deliver(row)
        // The row is left as "sending", and is picked up again when the claim expires.
        .catch((e) => log('settle_failed', { type: row.type, error: e.message }))
        .finally(() => inFlight.delete(job))
      inFlight.add(job)
      return job
    })
    return Promise.all(jobs)
  }

  return {
    enqueue,
    ack,
    cancel,
    tick,
    start() {
      timer = setInterval(() => {
        try {
          tick()
        } catch (e) {
          log('worker_failed', { error: e.message })
        }
      }, 1000)
    },
    async stop() {
      clearInterval(timer)
      await Promise.all(inFlight)
    },
  }
}

/** What the sender sees, worked out from the rows and the ack. */
export function statusOf(message, rows) {
  if (message.acked_at) return 'acked'
  if (rows.some((r) => r.state === 'waiting' || r.state === 'sending')) return 'trying'
  return rows.some((r) => r.state === 'sent') ? 'unanswered' : 'failed'
}
