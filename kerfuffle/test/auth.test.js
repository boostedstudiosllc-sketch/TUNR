import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadConfig } from '../src/config.js'
import { APP_URL, MINUTE, start, tokenIn } from './helpers.js'

test('a sign-in link works once, and only by POST', async (t) => {
  const w = await start(t)
  const b = w.browser()
  assert.equal((await b.call('GET', '/api/me')).status, 401)
  assert.equal((await b.call('POST', '/api/login', { email: ' New@Example.com ', ref: 'status' })).status, 202)
  assert.equal(w.mails[0].to.address, 'new@example.com')
  const token = tokenIn(w.mails[0].text)
  await b.raw('GET', `/login?token=${token}`)
  const { user, headers } = await b.call('POST', '/api/login/confirm', { token })
  assert.deepEqual([user.handle, user.allowGuests, user.guestsMayUsePaid], [null, true, false])
  assert.match(headers.get('set-cookie'), /HttpOnly; SameSite=Lax/)
  assert.equal(w.db.get('SELECT source FROM users').source, 'status')
  assert.equal((await w.browser().call('POST', '/api/login/confirm', { token })).error.code, 'bad_link')

  const me = await b.call('GET', '/api/me')
  assert.deepEqual(me.channels.map((c) => [c.type, c.verified, c.label]), [['email', true, 'n•••@example.com']])
  await b.call('POST', '/api/logout')
  assert.equal((await b.call('GET', '/api/me')).status, 401)
})

test('links expire, and the reply never says whether an account exists', async (t) => {
  const w = await start(t)
  await w.member('dana')
  const known = await w.browser().call('POST', '/api/login', { email: 'dana@example.com' })
  const unknown = await w.browser().call('POST', '/api/login', { email: 'nobody@example.com' })
  assert.deepEqual([known.status, known.ok], [unknown.status, unknown.ok])
  w.time += 16 * MINUTE
  assert.equal((await w.browser().call('POST', '/api/login/confirm', { token: tokenIn(w.mails[0].text) })).error.code, 'bad_link')
})

test('a removed sign-up email stays removed on the next sign-in', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana')
  const { channels } = await dana.call('GET', '/api/me')
  await dana.call('DELETE', `/api/channels/${channels[0].id}`)
  await dana.call('POST', '/api/login', { email: 'dana@example.com' })
  await dana.call('POST', '/api/login/confirm', { token: tokenIn(w.mails.at(-1).text) })
  assert.equal((await dana.call('GET', '/api/me')).channels.length, 0)
})

test('a mail failure is reported with its cause and without the address', async (t) => {
  const w = await start(t)
  w.mailFails = Object.assign(new Error('550 no such user x@example.com'), { responseCode: 550 })
  const { status, error } = await w.browser().call('POST', '/api/login', { email: 'x@example.com' })
  assert.equal(status, 502)
  assert.equal(error.message, "Couldn't send your sign-in link. The mail server refused it (error 550).")
})

test('only hashes of tokens are stored', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana')
  const sent = await w.send(w.browser(), 'dana')
  await w.pass()
  const ackToken = tokenIn(w.mails.at(-1).text)
  const dump = ['sessions', 'login_tokens', 'messages', 'ack_links'].flatMap((table) => w.db.all(`SELECT * FROM ${table}`))
  const text = JSON.stringify(dump)
  for (const secret of [dana.cookie.split('=')[1], sent.statusToken, ackToken]) assert.ok(!text.includes(secret))
})

test('writes need our Origin, JSON and a small body', async (t) => {
  const w = await start(t)
  const b = w.browser()
  const post = (headers, body = '{"email":"a@example.com"}') => b.raw('POST', '/api/login', { headers, body })
  const json = { 'content-type': 'application/json' }
  assert.equal((await post(json)).status, 403)
  assert.equal((await post({ ...json, origin: 'https://evil.example' })).status, 403)
  assert.equal((await post({ 'content-type': 'text/plain', origin: APP_URL })).status, 415)
  assert.equal((await post({ ...json, origin: APP_URL }, '[1]')).status, 400)
  assert.equal((await post({ ...json, origin: APP_URL }, `"${'x'.repeat(20_000)}"`)).status, 413)
  assert.equal(w.mails.length, 0)
})

test('settings are checked and say what is wrong', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana')
  await w.member('lee')
  const patch = async (body) => (await dana.call('PATCH', '/api/me', body)).error?.code
  assert.equal(await patch({ handle: 'LEE' }), 'handle_taken')
  assert.equal(await patch({ handle: 'support' }), 'handle_taken')
  assert.equal(await patch({ handle: 'a/b' }), 'bad_handle')
  assert.equal(await patch({ quietStart: '22:00' }), 'bad_time')
  assert.equal(await patch({ quietStart: ['22:00'], quietEnd: '07:00' }), 'bad_time')
  assert.equal(await patch({ timezone: 'Mars/Base' }), 'bad_timezone')
  assert.equal(await patch({ allowGuests: 'yes' }), 'bad_setting')
  assert.equal(await patch({}), 'nothing_to_change')
  assert.equal(await patch({ quietStart: '22:00', quietEnd: '07:00', timezone: 'Europe/Paris', maxLoudness: 'fuss' }), undefined)
})

test('deleting an account removes everything it held', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana')
  await w.connect(dana, 'sms', '+15550100123')
  await w.send(w.browser(), 'dana', 'kerfuffle')
  await dana.call('DELETE', '/api/me')
  for (const table of ['users', 'channels', 'messages', 'deliveries', 'sessions', 'phone_consents']) {
    assert.equal(w.db.get(`SELECT count(*) AS n FROM ${table}`).n, 0, table)
  }
})

test('production refuses an unsafe setup', () => {
  const good = { NODE_ENV: 'production', APP_URL: 'https://k.example', SMTP_URL: 'smtp://x', MAIL_FROM: 'a@k.example' }
  assert.equal(loadConfig(good).appUrl, 'https://k.example')
  assert.throws(() => loadConfig({ ...good, APP_URL: '' }), /APP_URL is not set/)
  assert.throws(() => loadConfig({ ...good, APP_URL: 'http://k.example' }), /https/)
  assert.throws(() => loadConfig({ ...good, SMTP_URL: '' }), /SMTP_URL/)
  assert.throws(() => loadConfig({ ...good, SMS_DAILY_CAP: 'lots' }), /SMS_DAILY_CAP/)
  assert.equal(loadConfig({}).host, '127.0.0.1')
})

test('production cookies are Secure and the log channel is gone', async (t) => {
  const w = await start(t, { env: { NODE_ENV: 'production', APP_URL: 'https://k.example' } })
  const b = w.browser()
  const call = (path, body) => b.raw('POST', path, { headers: { origin: 'https://k.example', 'content-type': 'application/json' }, body: JSON.stringify(body) })
  await call('/api/login', { email: 'a@example.com' })
  const res = await call('/api/login/confirm', { token: tokenIn(w.mails[0].text) })
  const cookie = res.headers.get('set-cookie')
  assert.match(cookie, /^__Host-session=.*; Path=\/;.*; Secure$/)
  assert.ok(res.headers.get('strict-transport-security'))
  b.cookie = cookie.split(';')[0]
  assert.ok(!(await b.call('GET', '/api/me')).available.includes('log'))
})
