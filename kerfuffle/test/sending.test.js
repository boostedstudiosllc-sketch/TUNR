import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clientIp } from '../src/http.js'
import { MINUTE, slackUrl, start, tokenIn } from './helpers.js'

test('the public page never shows a target', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana')
  await w.connect(dana, 'slack', slackUrl())
  const res = await w.browser().raw('GET', '/api/p/DANA')
  const text = await res.text()
  assert.deepEqual(JSON.parse(text), {
    name: 'Dana', handle: 'dana', maxLoudness: 'kerfuffle', allowGuests: true, paused: false, channelTypes: ['slack', 'email'],
  })
  const sent = await w.send(w.browser(), 'dana', 'fuss')
  w.respond = () => new Response('', { status: 400 })
  await w.pass()
  const status = JSON.stringify(await w.status(sent))
  assert.ok(!/hooks\.slack|secret1|@example/.test(status))
  assert.equal((await w.browser().call('GET', `/api/status/${sent.id}?token=wrong`)).status, 404)
})

test('guests: a name is needed, the owner can close the door', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana', { maxLoudness: 'fuss' })
  const lee = await w.member('lee')
  assert.equal((await w.send(w.browser(), 'dana', 'nudge', { fromName: '\u202e ' })).error.code, 'missing_field')
  assert.equal((await w.send(w.browser(), 'dana', 'nudge', { body: 'x'.repeat(281) })).error.message, 'Your message is 281 characters. The limit is 280.')
  assert.equal((await w.send(w.browser(), 'dana', 'kerfuffle')).error.code, 'too_loud')
  assert.equal((await w.send(w.browser(), 'dana', 'loud')).error.code, 'bad_loudness')
  assert.equal((await w.send(w.browser(), 'nobody')).status, 404)
  await dana.call('PATCH', '/api/me', { allowGuests: false })
  assert.equal((await w.send(w.browser(), 'dana')).error.code, 'sign_in_required')
  assert.equal((await w.send(lee, 'dana', 'nudge', { fromName: 'The Bank' })).status, 201)
  assert.equal((await dana.call('GET', '/api/inbox')).messages[0].fromName, 'Lee')
})

test('guests never reach paid channels unless the receiver opts in', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana')
  const lee = await w.member('lee')
  await w.connect(dana, 'sms', '+15550100123')
  await w.connect(dana, 'voice', '+15550100123')
  w.requests.length = 0
  const types = async (b) => (await b.call('GET', '/api/p/dana')).channelTypes
  assert.deepEqual(await types(w.browser()), ['email'])
  assert.deepEqual(await types(lee), ['sms', 'voice', 'email'])
  await w.send(w.browser(), 'dana', 'kerfuffle')
  await w.pass()
  await w.pass(6 * MINUTE)
  assert.equal(w.requests.length, 0)
  await w.send(lee, 'dana', 'kerfuffle')
  await w.pass()
  assert.equal(w.requests.length, 2)
  await dana.call('PATCH', '/api/me', { guestsMayUsePaid: true })
  await w.send(w.browser(), 'dana', 'kerfuffle')
  await w.pass()
  assert.equal(w.requests.length, 4)
})

test('blocking stops an account and a guest, waiting messages included', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana')
  const lee = await w.member('lee')
  const guest = w.browser()
  for (const sender of [lee, guest]) {
    const sent = await w.send(sender, 'dana', 'kerfuffle')
    await dana.call('POST', `/api/inbox/${sent.id}/block`)
    assert.equal((await w.status(sent)).state, 'failed')
    assert.equal((await w.send(sender, 'dana')).error.code, 'blocked')
  }
  lee.cookie = '' // signing out does not get around it
  assert.equal((await w.send(lee, 'dana')).error.code, 'blocked')
  assert.equal((await w.send(w.browser(), 'dana')).status, 201)

  const { blocks } = await dana.call('GET', '/api/blocks')
  assert.deepEqual(blocks.map((b) => b.fromName).sort(), ['Lee', 'Sam'])
  for (const { id } of blocks) await dana.call('DELETE', `/api/blocks/${id}`)
  assert.equal((await w.send(guest, 'dana')).status, 201)
})

test('blocking a guest cancels at once everything the block covers, and nothing else', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana')
  const guest = w.browser()
  const lee = await w.member('lee')
  lee.ip = guest.ip
  const blocked = await w.send(guest, 'dana', 'kerfuffle')
  const sameConnection = await w.send(lee, 'dana', 'kerfuffle')
  const stranger = await w.send(w.browser(), 'dana', 'kerfuffle')
  await dana.call('POST', `/api/inbox/${blocked.id}/block`)
  const states = []
  for (const sent of [blocked, sameConnection, stranger]) states.push((await w.status(sent)).state)
  assert.deepEqual(states, ['failed', 'failed', 'trying'])
})

const repeat = async (n, fn) => {
  const codes = []
  for (let i = 0; i < n; i++) codes.push((await fn(i)).error?.code ?? 'ok')
  return codes.findIndex((c) => c === 'rate_limited')
}

test('limits: sender and receiver pair, connection, guests, receiver, sign-in', async (t) => {
  const w = await start(t)
  await w.member('dana')
  const guest = w.browser()
  assert.equal(await repeat(7, () => w.send(guest, 'dana')), 5)
  w.time += 11 * MINUTE
  assert.equal((await w.send(guest, 'dana')).status, 201)
  // Changing the last part of an IPv6 address does not help.
  assert.equal(await repeat(7, (i) => w.send(w.browser(`2001:db8:1:2::${i + 1}`), 'dana')), 5)

  w.time += 2 * 60 * MINUTE
  assert.equal(await repeat(25, () => w.send(w.browser(), 'dana')), 20, 'guests together')
  w.time += 2 * 60 * MINUTE
  const member = await w.member('lee')
  const ids = []
  for (let i = 0; i < 61; i++) ids.push(w.db.run('INSERT INTO users (id, email, name, created_at) VALUES (?, ?, ?, 0)', `u${i}`, `u${i}@example.com`, `U${i}`))
  assert.equal(await repeat(61, (i) => {
    w.db.run('UPDATE sessions SET user_id = ? WHERE user_id NOT IN (SELECT id FROM users WHERE handle = ?)', `u${i}`, 'dana')
    member.ip = `198.51.100.${i}`
    return w.send(member, 'dana')
  }) > -1, true, 'receiver overall')

  assert.equal(await repeat(7, () => w.browser().call('POST', '/api/login', { email: 'x@example.com' })), 5)
  for (let i = 0; i < 6; i++) await w.member(`page${i}`)
  const busy = w.browser()
  assert.equal(await repeat(22, (i) => w.send(busy, `page${i % 6}`)), 20, 'one connection')
})

test('forwarded addresses count only as far as our own proxies', () => {
  const req = { headers: { 'x-forwarded-for': '6.6.6.6, 1.1.1.1' }, socket: { remoteAddress: '::ffff:10.0.0.1' } }
  assert.equal(clientIp(req, 0), '10.0.0.1')
  assert.equal(clientIp(req, 1), '1.1.1.1')
  assert.equal(clientIp({ headers: {}, socket: req.socket }, 1), '10.0.0.1')
})

test('pages carry security headers, and only public files are served', async (t) => {
  const w = await start(t)
  const b = w.browser()
  const page = await b.raw('GET', '/k/whatever')
  assert.match(page.headers.get('content-security-policy'), /script-src 'self';/)
  assert.equal(page.headers.get('cache-control'), 'no-store')
  assert.equal(page.headers.get('referrer-policy'), 'same-origin')
  for (const path of ['/..%2fpackage.json', '/%2e%2e/package.json', '/.env', '/js/..%5c..%5cserver.js', '/server.js', '/%00', '/nope']) {
    assert.equal((await b.raw('GET', path)).status, 404, path)
  }
  assert.equal((await b.raw('GET', '/%zz')).status, 400)
  assert.equal((await b.raw('POST', '/')).status, 405)
  assert.equal((await b.call('GET', '/api/nope')).error.code, 'not_found')
  assert.equal((await b.call('GET', '/healthz')).ok, true)
})

test('old messages are purged', async (t) => {
  const w = await start(t)
  await w.member('dana')
  await w.send(w.browser(), 'dana')
  w.time += 31 * 24 * 60 * MINUTE
  w.app.purge()
  for (const table of ['messages', 'deliveries', 'hits', 'sessions']) assert.equal(w.db.get(`SELECT count(*) AS n FROM ${table}`).n, 0, table)
})

test('someone signed in with no page yet is marked as a guest, because they typed their name', async (t) => {
  const w = await start(t)
  await w.member('dana')
  const newcomer = w.browser()
  await newcomer.call('POST', '/api/login', { email: 'new@example.com' })
  await newcomer.call('POST', '/api/login/confirm', { token: tokenIn(w.mails.pop().text) })
  assert.equal((await w.send(newcomer, 'dana', 'nudge', { fromName: 'Mum' })).status, 201)
  await w.pass()
  assert.match(w.mails.pop().subject, /^Mum \(guest\) via /)
})

test('sending again with the same key does not send twice', async (t) => {
  const w = await start(t)
  await w.member('dana')
  await w.member('lee')
  const sam = w.browser()
  const statusToken = 'k'.repeat(43)
  const first = await w.send(sam, 'dana', 'nudge', { statusToken })
  assert.equal(first.status, 201)
  assert.equal(first.statusToken, statusToken)
  const again = await w.send(sam, 'dana', 'nudge', { statusToken })
  assert.equal(again.status, 200)
  assert.equal(again.id, first.id)
  await w.pass()
  assert.equal(w.mails.length, 1)
  assert.notEqual((await w.send(sam, 'lee', 'nudge', { statusToken })).id, first.id)
  assert.equal((await w.send(sam, 'dana', 'nudge', { statusToken: 'short' })).error.code, 'bad_status_key')
})
