import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { discordUrl, MINUTE, SECOND, slackUrl, start, tokenIn } from './helpers.js'

const HOUR = 60 * MINUTE

/** Dana with slack, discord and email, in that order. */
async function withThree(t, options, settings) {
  const w = await start(t, options)
  const dana = await w.member('dana', settings)
  await w.connect(dana, 'slack', slackUrl())
  await w.connect(dana, 'discord', discordUrl())
  w.requests.length = w.mails.length = 0
  w.count = () => [w.requests.filter((r) => r.url.includes('slack')).length, w.requests.filter((r) => r.url.includes('discord')).length, w.mails.length]
  return { w, dana }
}
const states = async (w, sent) => (await w.status(sent)).deliveries.map((d) => d.state)

test('nudge uses the first channel only', async (t) => {
  const { w } = await withThree(t)
  const sent = await w.send(w.browser(), 'dana', 'nudge')
  assert.equal((await w.status(sent)).state, 'trying')
  await w.pass()
  await w.pass(HOUR)
  assert.deepEqual(w.count(), [1, 0, 0])
  assert.equal((await w.status(sent)).state, 'unanswered')
})

test('fuss goes one channel a minute', async (t) => {
  const { w } = await withThree(t)
  await w.send(w.browser(), 'dana', 'fuss')
  await w.pass()
  assert.deepEqual(w.count(), [1, 0, 0])
  await w.pass(59 * SECOND)
  assert.deepEqual(w.count(), [1, 0, 0])
  await w.pass(SECOND)
  assert.deepEqual(w.count(), [1, 1, 0])
  await w.pass(MINUTE)
  assert.deepEqual(w.count(), [1, 1, 1])
})

test('kerfuffle goes everywhere at once and repeats once after five minutes', async (t) => {
  const { w } = await withThree(t)
  const sent = await w.send(w.browser(), 'dana', 'kerfuffle')
  await w.pass()
  assert.deepEqual(w.count(), [1, 1, 1])
  assert.equal((await w.status(sent)).state, 'trying')
  await w.pass(5 * MINUTE)
  assert.deepEqual(w.count(), [2, 2, 2])
  await w.pass(HOUR)
  assert.deepEqual(w.count(), [2, 2, 2])
})

test('"Got it" cancels what is waiting, on any link, once; opening the link does nothing', async (t) => {
  const { w, dana } = await withThree(t)
  const sent = await w.send(w.browser(), 'dana', 'kerfuffle')
  await w.pass()
  const token = tokenIn(w.mails[0].text)
  const anyone = w.browser()
  for (const path of [`/k/${token}`, `/api/k/${token}`]) {
    await anyone.raw('GET', path)
    await anyone.raw('HEAD', path)
  }
  const seen = await anyone.call('GET', `/api/k/${token}`)
  assert.deepEqual([seen.state, seen.fromName, seen.fromHandle, seen.handle, seen.body], ['open', 'Sam', null, 'dana', 'Call me'])
  assert.equal((await w.status(sent)).state, 'trying')

  const acked = await anyone.call('POST', `/api/k/${token}`)
  assert.deepEqual([acked.state, acked.reply], ['acked', null])
  w.time += SECOND
  const again = await anyone.call('POST', `/api/k/${token}`, { reply: 'On my way' })
  assert.deepEqual([again.ackedAt, again.reply], [acked.ackedAt, 'On my way'])
  await w.pass(HOUR)
  assert.deepEqual(w.count(), [1, 1, 1])
  const status = await w.status(sent)
  assert.deepEqual([status.state, status.reply], ['acked', 'On my way'])
  assert.deepEqual(status.deliveries.map((d) => d.state), ['sent', 'sent', 'sent', 'cancelled', 'cancelled', 'cancelled'])
  assert.equal((await dana.call('GET', '/api/inbox')).messages[0].state, 'acked')
})

test('an ack from the inbox works, and only for its owner', async (t) => {
  const { w, dana } = await withThree(t)
  const lee = await w.member('lee')
  const sent = await w.send(lee, 'dana', 'fuss')
  const { messages: [message] } = await dana.call('GET', '/api/inbox')
  assert.deepEqual([message.fromName, message.fromHandle], ['Lee', 'lee'])
  assert.equal((await lee.call('POST', `/api/inbox/${message.id}/ack`)).status, 404)
  await dana.call('POST', `/api/inbox/${message.id}/ack`)
  await w.pass(HOUR)
  assert.deepEqual(w.count(), [0, 0, 0])
  assert.equal((await w.status(sent)).state, 'acked')
})

test('an ack while a send is failing stops the retry', async (t) => {
  const { w, dana } = await withThree(t)
  const sent = await w.send(w.browser(), 'dana')
  let release
  w.respond = () => new Promise((resolve) => { release = () => resolve(new Response('', { status: 500 })) })
  const sending = w.pass()
  await dana.call('POST', `/api/inbox/${sent.id}/ack`)
  release()
  await sending
  assert.deepEqual(await states(w, sent), ['cancelled'])
})

test('retries twice, then fails and tells the owner; a refusal is not retried', async (t) => {
  const { w, dana } = await withThree(t)
  w.respond = () => new Response('', { status: 503 })
  const sent = await w.send(w.browser(), 'dana')
  await w.pass()
  assert.deepEqual(await states(w, sent), ['waiting'])
  await w.pass(14 * SECOND)
  assert.deepEqual(w.count(), [1, 0, 0])
  await w.pass(SECOND)
  await w.pass(MINUTE)
  await w.pass(HOUR)
  assert.deepEqual(w.count(), [3, 0, 0])
  const { state, deliveries: [d] } = await w.status(sent)
  assert.deepEqual([state, d.state, d.reason], ['failed', 'failed', 'Slack refused it (error 503).'])
  assert.equal((await dana.call('GET', '/api/me')).channels[0].problem, 'Slack refused it (error 503).')

  w.respond = () => new Response('', { status: 400 })
  await w.send(w.browser(), 'dana')
  await w.pass()
  await w.pass(HOUR)
  assert.deepEqual(w.count(), [4, 0, 0])

  w.respond = () => new Response('ok')
  await w.send(w.browser(), 'dana')
  await w.pass()
  assert.equal((await dana.call('GET', '/api/me')).channels[0].problem, null)

  w.respond = () => new Response('', { status: 404 })
  await w.send(w.browser(), 'dana')
  await w.pass()
  assert.equal((await dana.call('GET', '/api/me')).channels[0].verified, false)
})

test('changed_at moves on every change of state, and stays the send time once sent', async (t) => {
  const { w } = await withThree(t)
  const row = () => ({ ...w.db.get('SELECT state, changed_at FROM deliveries') })
  w.respond = () => new Response('', { status: 503 })
  await w.send(w.browser(), 'dana')
  await w.pass(2 * SECOND)
  assert.deepEqual(row(), { state: 'waiting', changed_at: w.time })
  w.respond = () => new Response('ok')
  await w.pass(20 * SECOND)
  const sentAt = w.time
  assert.deepEqual(row(), { state: 'sent', changed_at: sentAt })
  await w.pass(HOUR)
  w.app.delivery.ack(w.db.get('SELECT id FROM messages').id, null)
  assert.deepEqual(row(), { state: 'sent', changed_at: sentAt })
  w.db.run("UPDATE deliveries SET state = 'sending'") // as a crash would leave it
  w.db.run('UPDATE messages SET acked_at = NULL')
  let release
  w.respond = () => new Promise((resolve) => { release = () => resolve(new Response('ok')) })
  const sending = w.pass()
  assert.deepEqual(row(), { state: 'sending', changed_at: w.time })
  release()
  await sending
})

test('quiet hours hold messages across midnight, in the receiver\'s time zone', async (t) => {
  // 21:30 UTC is 23:30 in Paris in summer.
  const quiet = { quietStart: '22:00', quietEnd: '07:00', timezone: 'Europe/Paris' }
  const { w } = await withThree(t, { at: '2026-06-01T21:30:00Z' }, quiet)
  const sent = await w.send(w.browser(), 'dana', 'fuss')
  await w.pass()
  const { state, deliveries } = await w.status(sent)
  assert.equal(state, 'trying')
  assert.deepEqual(deliveries.map((d) => [d.state, d.reason, d.at]), [
    ['waiting', 'quiet_hours', '2026-06-02T05:00:00.000Z'],
    ['waiting', 'quiet_hours', '2026-06-02T05:01:00.000Z'],
    ['waiting', 'quiet_hours', '2026-06-02T05:02:00.000Z'],
  ])
  w.time = Date.parse('2026-06-02T04:59:59Z')
  await w.pass()
  assert.deepEqual(w.count(), [0, 0, 0])
  await w.pass(SECOND)
  assert.deepEqual(w.count(), [1, 0, 0])
})

test('a repeat that lands in quiet hours waits; quiet hours set later still count', async (t) => {
  const { w, dana } = await withThree(t, { at: '2026-06-01T21:58:00Z' }, { quietStart: '22:00', quietEnd: '07:00' })
  const sent = await w.send(w.browser(), 'dana', 'kerfuffle')
  await w.pass()
  assert.deepEqual((await w.status(sent)).deliveries.map((d) => d.at.slice(11, 16)), ['21:58', '21:58', '21:58', '07:00', '07:00', '07:00'])

  await dana.call('PATCH', '/api/me', { quietStart: null, quietEnd: null })
  const second = await w.send(w.browser(), 'dana', 'fuss')
  await dana.call('PATCH', '/api/me', { quietStart: '21:00', quietEnd: '08:00' })
  await w.pass()
  const held = (await w.status(second)).deliveries
  assert.deepEqual(held.map((d) => [d.at.slice(11, 16), d.reason]), [['08:00', 'quiet_hours'], ['08:01', 'quiet_hours'], ['08:02', 'quiet_hours']])
})

test('quiet hours survive the clocks changing', async (t) => {
  // New York springs forward on 8 March 2026: 07:00 local is 11:00 UTC, not 12:00.
  const quiet = { quietStart: '22:00', quietEnd: '07:00', timezone: 'America/New_York' }
  const { w } = await withThree(t, { at: '2026-03-08T04:00:00Z' }, quiet)
  const sent = await w.send(w.browser(), 'dana')
  assert.equal((await w.status(sent)).deliveries[0].at, '2026-03-08T11:00:00.000Z')
})

test('pausing or disconnecting stops what is waiting', async (t) => {
  const { w, dana } = await withThree(t)
  const sent = await w.send(w.browser(), 'dana', 'fuss')
  await w.pass()
  const { channels } = await dana.call('GET', '/api/me')
  await dana.call('DELETE', `/api/channels/${channels[1].id}`)
  assert.deepEqual(await states(w, sent), ['sent', 'cancelled', 'waiting'])
  await dana.call('PATCH', '/api/me', { paused: true })
  await w.pass(HOUR)
  assert.deepEqual(w.count(), [1, 0, 0])
  assert.equal((await w.send(w.browser(), 'dana')).error.code, 'paused')
})

test('after a crash mid-send the message goes out again, with its spacing', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'kerfuffle-'))
  t.after(() => rmSync(dir, { recursive: true }))
  const dbPath = join(dir, 'app.db')
  const { w: before } = await withThree(t, { dbPath })
  const sent = await before.send(before.browser(), 'dana', 'fuss')
  await before.pass()
  // The state a kill -9 leaves behind: claimed, never settled.
  before.db.run("UPDATE deliveries SET state = 'sending' WHERE id = 1")
  await before.close()

  const w = await start(t, { dbPath, at: '2026-06-01T12:00:30Z' })
  await w.pass()
  assert.equal(w.requests.length, 0, 'the claim is still fresh')
  await w.pass(HOUR)
  assert.equal(w.requests.length, 1)
  assert.match(w.requests[0].url, /slack/)
  await w.pass(30 * SECOND)
  assert.equal(w.requests.length, 1)
  await w.pass(MINUTE)
  assert.match(w.requests[1].url, /discord/)
  await w.pass(MINUTE)
  assert.deepEqual(await states(w, sent), ['sent', 'sent', 'sent'])
  // Links from before the restart still work.
  assert.equal(w.db.get('SELECT count(*) AS n FROM ack_links').n, 4)
})
