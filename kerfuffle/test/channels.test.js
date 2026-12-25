import assert from 'node:assert/strict'
import { createECDH, randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { cheapText } from '../src/channels/twilio.js'
import { discordUrl, MINUTE, slackUrl, start } from './helpers.js'

const form = (request) => Object.fromEntries(new URLSearchParams(request.body))
const subscription = (endpoint) => {
  const ecdh = createECDH('prime256v1')
  return { endpoint, keys: { p256dh: ecdh.generateKeys('base64url'), auth: randomBytes(16).toString('base64url') } }
}

test('an unverified channel never receives a message', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana')
  const { channels: [email] } = await dana.call('GET', '/api/me')
  const { channel } = await dana.call('POST', '/api/channels', { type: 'slack', target: slackUrl() })
  assert.equal(channel.verified, false)
  assert.equal((await dana.call('POST', `/api/channels/${channel.id}/test`)).error.code, 'not_verified')
  w.requests.length = 0

  const sent = await w.send(w.browser(), 'dana', 'kerfuffle')
  await w.pass()
  await w.pass(6 * MINUTE)
  assert.equal(w.requests.length, 0)
  assert.deepEqual(new Set((await w.status(sent)).deliveries.map((d) => d.type)), new Set(['email']))

  await dana.call('DELETE', `/api/channels/${email.id}`)
  assert.equal((await w.send(w.browser(), 'dana')).error.code, 'no_channels')
  assert.deepEqual((await w.browser().call('GET', '/api/p/dana')).channelTypes, [])
})

test('codes: five tries, ten minutes, and resending starts over', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana')
  const add = () => dana.call('POST', '/api/channels', { type: 'slack', target: slackUrl() })
  const code = () => /\d{6}/.exec(JSON.parse(w.requests.at(-1).body).text)[0]
  const { channel } = await add()
  const verify = (value) => dana.call('POST', `/api/channels/${channel.id}/verify`, { code: value })
  const wrong = String((Number(code()) + 1) % 1_000_000).padStart(6, '0')
  for (let i = 0; i < 5; i++) assert.equal((await verify(wrong)).error.code, 'wrong_code')
  assert.equal((await verify(code())).error.code, 'too_many_tries')

  assert.equal((await add()).channel.id, channel.id)
  w.time += 11 * MINUTE
  assert.equal((await verify(code())).error.code, 'code_expired')
  await add()
  assert.equal((await verify(code())).channel.verified, true)
  assert.equal((await add()).error.code, 'already_added')
})

test('nobody can touch another person\'s channel', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana')
  const lee = await w.member('lee')
  const { channels: [{ id }] } = await dana.call('GET', '/api/me')
  assert.equal((await lee.call('DELETE', `/api/channels/${id}`)).status, 404)
  assert.equal((await lee.call('POST', `/api/channels/${id}/test`)).status, 404)
  assert.equal((await lee.call('PUT', '/api/channels/order', { ids: [id] })).error.code, 'stale_order')
})

test('new channels go ahead of the automatic sign-up email, until someone orders them by hand', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana')
  await w.connect(dana, 'slack', slackUrl())
  await w.connect(dana, 'discord', discordUrl())
  const { channels } = await dana.call('GET', '/api/me')
  assert.deepEqual(channels.map((c) => c.type), ['slack', 'discord', 'email'])
  const moved = await dana.call('PUT', '/api/channels/order', { ids: [channels[2], channels[0], channels[1]].map((c) => c.id) })
  assert.deepEqual(moved.channels.map((c) => c.type), ['email', 'slack', 'discord'])
  await w.connect(dana, 'ntfy', 'hard-to-guess')
  assert.equal((await dana.call('GET', '/api/me')).channels.at(-1).type, 'ntfy')
})

test('targets that could reach somewhere else are refused', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana')
  const refused = [
    ['slack', 'https://hooks.slack.com.evil.example/services/T1/B1/x'], ['slack', 'http://hooks.slack.com/services/T1/B1/x'],
    ['slack', 'https://hooks.slack.com:8443/services/T1/B1/x'], ['slack', 'https://a:b@hooks.slack.com/services/T1/B1/x'],
    ['slack', 'https://hooks.slack.com/../admin'], ['discord', 'https://169.254.169.254/api/webhooks/1/x'],
    ['discord', 'https://discord.com/api/webhooks/1/x/../../../users'], ['push', subscription('https://localhost/x')],
    ['push', subscription('https://evilnotify.windows.com/x')], ['email', 'a@example.com, b@example.com'], ['email', 'a@localhost'],
    ['sms', '+449005550100'], ['sms', '555 0100'], ['telegram', '-1001234567'], ['ntfy', '../x'], ['ntfy', 'short'],
  ]
  for (const [type, target] of refused) {
    const { error } = await dana.call('POST', '/api/channels', { type, target, consent: true })
    assert.equal(error?.code, 'bad_target', `${type} ${JSON.stringify(target)}`)
  }
  assert.equal(w.requests.length, 0)
  assert.equal((await dana.call('POST', '/api/channels', { type: 'fax', target: 'x' })).error.code, 'bad_channel')
})

test('phone channels need a tick, and leave a dated record', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana')
  const target = '+1 (555) 010-0123'
  assert.equal((await dana.call('POST', '/api/channels', { type: 'sms', target })).error.code, 'consent_needed')
  assert.equal(w.requests.length, 0)
  const { channel } = await dana.call('POST', '/api/channels', { type: 'sms', target, consent: true })
  assert.equal(channel.label, '•••• 0123')
  await dana.call('DELETE', `/api/channels/${channel.id}`)
  const record = w.db.get('SELECT number, wording, agreed_at FROM phone_consents')
  assert.deepEqual([record.number, record.agreed_at], ['+15550100123', w.time])
  assert.equal(record.wording, (await dana.call('GET', '/api/me')).phoneConsent)
})

test('text messages name the sender, stay cheap, and the first says how to stop', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana', { guestsMayUsePaid: true })
  await dana.call('POST', '/api/channels', { type: 'sms', target: '+15550100123', consent: true })
  const first = w.requests.at(-1)
  assert.equal(first.url, 'https://api.twilio.com/2010-04-01/Accounts/AC1/Messages.json')
  assert.equal(first.headers.authorization, `Basic ${Buffer.from('AC1:secret').toString('base64')}`)
  assert.match(form(first).Body, /Kerfuffle code\n\d{6} .*Reply STOP to opt out\.$/s)
  w.requests.length = 0
  await w.connect(dana, 'sms', '+15550100124')
  await w.send(w.browser(), 'dana', 'nudge', { body: 'It’s time 🎂 — now' })
  await w.pass()
  const { To, From, Body } = form(w.requests.at(-1))
  assert.deepEqual([To, From], ['+15550100124', '+15550100000'])
  assert.match(Body, /^Sam \(guest\) via Kerfuffle\nIt's time - now\n\nGot it: http:\/\/kerfuffle\.test\/k\/[\w-]{43}$/)
  assert.equal(cheapText('Привет 👨‍👩‍👧 é'), 'Привет é')
})

test('calls say who is calling and how to reach us, and pressing 1 is "Got it"', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana', { guestsMayUsePaid: true })
  await w.connect(dana, 'voice', '+15550100123')
  const sent = await w.send(w.browser(), 'dana', 'nudge', { body: '</Say><Dial>+1900</Dial>' })
  await w.pass()
  const { Twiml } = form(w.requests.at(-1))
  assert.match(Twiml, /This is Kerfuffle, an automated call\..*Sam \(guest\) via Kerfuffle.*Press 1.*call 1, 5, 5, 5, 0, 1, 0, 0, 0, 0, 1\./)
  assert.ok(!Twiml.includes('<Dial>'))
  const action = new URL(/action="([^"]+)"/.exec(Twiml)[1]).pathname
  const press = (Digits) => w.browser().raw('POST', action, { headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `Digits=${Digits}` })
  await press(2)
  assert.equal((await w.status(sent)).state, 'unanswered')
  const res = await press(1)
  assert.equal(res.headers.get('content-type'), 'text/xml')
  assert.equal((await w.status(sent)).state, 'acked')

  const without = await start(t, { env: { VOICE_CONTACT_NUMBER: '' } })
  const { available } = await (await without.member('dana')).call('GET', '/api/me')
  assert.ok(available.includes('sms') && !available.includes('voice'))
})

test('a number that replied STOP is disconnected', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana', { guestsMayUsePaid: true })
  await w.connect(dana, 'sms', '+15550100123')
  w.respond = () => Response.json({ code: 21610 }, { status: 400 })
  await w.send(w.browser(), 'dana')
  await w.pass()
  const { channels: [sms] } = await dana.call('GET', '/api/me')
  assert.equal(sms.verified, false)
  assert.match(sms.problem, /replied STOP/)
})

test('codes, tests, messages and retries all count towards the daily cap', async (t) => {
  const w = await start(t, { env: { SMS_DAILY_CAP: '4' } })
  const dana = await w.member('dana', { guestsMayUsePaid: true })
  const id = await w.connect(dana, 'sms', '+15550100123') // 1
  await dana.call('POST', `/api/channels/${id}/test`) // 2
  w.requests.length = 0
  w.respond = () => new Response('', { status: 503 })
  const sent = await w.send(w.browser(), 'dana')
  await w.pass() // 3
  await w.pass(20_000) // 4
  await w.pass(MINUTE) // over
  assert.equal(w.requests.length, 2)
  const { state, deliveries } = await w.status(sent)
  assert.deepEqual([state, deliveries[0].reason], ['failed', "This server's daily sms limit is used up."])
})

test('slack, discord, telegram, ntfy and push get what they expect', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana')
  await w.connect(dana, 'slack', slackUrl())
  await w.connect(dana, 'discord', discordUrl())
  await w.connect(dana, 'telegram', '12345678')
  await w.connect(dana, 'ntfy', 'hard-to-guess')
  const push = subscription('https://fcm.googleapis.com/fcm/send/abc')
  await dana.call('POST', '/api/channels', { type: 'push', target: push })
  w.db.run("UPDATE channels SET verified_at = 1 WHERE type = 'push'") // its code is encrypted to the browser
  w.requests.length = 0
  await w.send(w.browser(), 'dana', 'kerfuffle', { body: '<!channel> @everyone' })
  await w.pass()

  const by = (part) => w.requests.find((r) => r.url.includes(part))
  const json = (part) => JSON.parse(by(part).body)
  assert.equal(by('slack').url, slackUrl())
  assert.match(json('slack').text, /&lt;!channel&gt;/)
  assert.deepEqual(json('discord').allowed_mentions, { parse: [] })
  assert.equal(by('telegram').url, 'https://api.telegram.org/botbot1/sendMessage')
  assert.deepEqual([json('telegram').chat_id, 'parse_mode' in json('telegram')], ['12345678', false])
  assert.deepEqual([by('ntfy').url, json('ntfy').topic], ['https://ntfy.sh/', 'hard-to-guess'])
  assert.equal(by('fcm').url, push.endpoint)
  assert.match(by('fcm').headers.Authorization, /^vapid t=/)
  assert.ok(!by('fcm').body.toString().includes('everyone'))
  assert.ok(w.requests.every((r) => r.method === 'POST' && r.redirect === 'error' && r.signal))
  assert.equal(w.requests.length, 5)
  assert.match(w.mails.at(-1).html, /&#60;!channel&#62;/)
})

test('a failed code keeps nothing and says why', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana')
  w.respond = () => { throw new TypeError('fetch failed') }
  const { status, error } = await dana.call('POST', '/api/channels', { type: 'slack', target: slackUrl() })
  assert.deepEqual([status, error.message], [502, "Couldn't send your code. Couldn't reach Slack."])
  assert.equal((await dana.call('GET', '/api/me')).channels.length, 1)
})
