import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { test } from 'node:test'
import { optOutWord, signedByTwilio } from '../src/channels/twilio.js'
import { discordUrl, MINUTE, SECOND, slackUrl, start } from './helpers.js'

// Nearly all of these were written to fail first: each proves a hole found in an audit, and guards the fix.

const HOUR = 60 * MINUTE
const PHONE = '+12125550123'

/** Starts a send that the provider will refuse with "try again", runs `during` while it is in the air, then lets it fail. */
async function failWhile(w, during) {
  let release
  w.respond = () => new Promise((resolve) => { release = () => resolve(new Response('', { status: 503 })) })
  const sending = w.pass()
  await during()
  release()
  await sending
  w.respond = () => new Response('ok')
  w.requests.length = 0
}

test('a message being sent when its sender is blocked is not retried', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana')
  const lee = await w.member('lee')
  await w.connect(dana, 'slack', slackUrl())
  for (const sender of [w.browser(), lee]) {
    const sent = await w.send(sender, 'dana')
    await failWhile(w, () => dana.call('POST', `/api/inbox/${sent.id}/block`))
    await w.pass(HOUR)
    assert.equal(w.requests.length, 0)
    assert.equal((await w.status(sent)).state, 'failed')
  }
})

test('a message being sent when the page is paused is not retried', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana')
  await w.connect(dana, 'slack', slackUrl())
  const sent = await w.send(w.browser(), 'dana')
  await failWhile(w, () => dana.call('PATCH', '/api/me', { paused: true }))
  await w.pass(HOUR)
  assert.equal(w.requests.length, 0)
  assert.equal((await w.status(sent)).deliveries[0].reason, 'This page was paused.')
})

test('taking back "guests may text and call" stops the repeat that is still waiting', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana', { guestsMayUsePaid: true })
  const lee = await w.member('lee')
  await w.connect(dana, 'voice', PHONE)
  w.requests.length = 0
  await w.send(w.browser(), 'dana', 'kerfuffle')
  await w.send(lee, 'dana', 'kerfuffle')
  await w.pass()
  assert.equal(w.requests.length, 2)
  await dana.call('PATCH', '/api/me', { guestsMayUsePaid: false })
  await w.pass(6 * MINUTE)
  assert.equal(w.requests.length, 3, 'only the repeat from the signed-in sender')
})

test('a blocked sender cannot come back by making an account, or by deleting one and signing up again', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana')
  const guest = w.browser()
  const sent = await w.send(guest, 'dana')
  await dana.call('POST', `/api/inbox/${sent.id}/block`)
  const account = await w.member('sam')
  account.ip = guest.ip
  assert.equal((await w.send(account, 'dana')).error?.code, 'blocked')

  const lee = await w.member('lee')
  const second = await w.send(lee, 'dana')
  await dana.call('POST', `/api/inbox/${second.id}/block`)
  await lee.call('DELETE', '/api/me')
  const again = await w.member('lee')
  again.ip = lee.ip
  assert.equal((await w.send(again, 'dana')).error?.code, 'blocked')
  // Someone else on another connection is unaffected.
  assert.equal((await w.send(await w.member('kim'), 'dana')).status, 201)
})

test('one connection cannot bury a stranger in sign-in links', async (t) => {
  const w = await start(t)
  const attacker = w.browser()
  for (let i = 0; i < 24 * 4; i++) {
    for (let n = 0; n < 5; n++) await attacker.call('POST', '/api/login', { email: 'victim@example.com' })
    w.time += 15 * MINUTE + SECOND
  }
  assert.ok(w.mails.length <= 15, `${w.mails.length} emails in a day`)
  // The person themselves, elsewhere, can still sign in.
  assert.equal((await w.browser().call('POST', '/api/login', { email: 'victim@example.com' })).status, 202)
})

test('+tags and Gmail dots do not get around the limit for one mailbox', async (t) => {
  const w = await start(t)
  const same = ['victim+1@example.com', 'victim+2@example.com', 'victim@example.com', 'victim+3@example.com', 'victim+4@example.com', 'victim+5@example.com']
  const last = async (emails) => {
    let reply
    for (const email of emails) reply = await w.browser().call('POST', '/api/login', { email })
    return reply.error?.code
  }
  assert.equal(await last(same), 'rate_limited')
  assert.equal(await last(['vic.tim@gmail.com', 'v.ictim@gmail.com', 'vi.ctim@gmail.com', 'victim@gmail.com', 'victi.m@gmail.com', 'v.i.ctim@googlemail.com']), 'rate_limited')
  // The mail still goes to the address as typed.
  assert.equal(w.mails[0].to.address, 'victim+1@example.com')

  const dana = await w.member('dana')
  const codes = []
  for (let i = 0; i < 6; i++) codes.push((await dana.call('POST', '/api/channels', { type: 'email', target: `other+${i}@example.com` })).error?.code)
  assert.equal(codes.at(-1), 'rate_limited')
})

test('verification codes cannot be used to pester one phone all day', async (t) => {
  const w = await start(t, { env: { SMS_DAILY_CAP: '1000', VOICE_DAILY_CAP: '1000' } })
  const attackers = [await w.member('one'), await w.member('two')]
  for (let hour = 0; hour < 23; hour++) {
    for (const b of attackers) for (const type of ['sms', 'voice']) await b.call('POST', '/api/channels', { type, target: PHONE, consent: true })
    w.time += HOUR
  }
  assert.ok(w.requests.length <= 10, `${w.requests.length} texts and calls in a day`)
})

test('"+1" means the US and Canada, not the premium and Caribbean numbers that share it', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana')
  for (const target of ['+19005550123', '+18765550123', '+18095550123', '+14735550123', '+12685550123']) {
    for (const type of ['sms', 'voice']) {
      assert.equal((await dana.call('POST', '/api/channels', { type, target, consent: true })).error?.code, 'bad_target', target)
    }
  }
  assert.equal(w.requests.length, 0)
  const open = await start(t, { env: { PHONE_PREFIXES: '+1,+1876' } })
  const lee = await open.member('lee')
  assert.equal((await lee.call('POST', '/api/channels', { type: 'sms', target: '+18765550123', consent: true })).status, 201)
  assert.equal((await lee.call('POST', '/api/channels', { type: 'sms', target: '+14735550123', consent: true })).error.code, 'bad_target')
})

test('STOP ends calls to that number too, on every account that has it', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana')
  const lee = await w.member('lee')
  await w.connect(dana, 'sms', PHONE)
  await w.connect(dana, 'voice', PHONE)
  await w.connect(lee, 'voice', PHONE)
  await w.connect(lee, 'sms', '+12125550199')
  w.respond = () => Response.json({ code: 21610 }, { status: 400 })
  await w.send(lee, 'dana', 'nudge')
  await w.pass()
  const verified = async (b) => (await b.call('GET', '/api/me')).channels.filter((c) => c.verified).map((c) => c.type)
  assert.deepEqual(await verified(dana), ['email'])
  assert.deepEqual(await verified(lee), ['sms', 'email'])
})

test('a guest cannot hide a link behind other words in Discord', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana')
  await w.connect(dana, 'discord', discordUrl())
  for (const body of ['[Got it](https://evil.example)', '\\[Got it](https://evil.example)', '\\\\[Got it](https://evil.example)']) {
    await w.send(w.browser(), 'dana', 'nudge', { body })
    await w.pass()
    const { content } = JSON.parse(w.requests.at(-1).body)
    const [, slashes] = /(\\*)\[Got it\]/.exec(content)
    assert.equal(slashes.length % 2, 1, `the bracket is live in: ${content}`)
  }
  assert.match(JSON.parse(w.requests.at(-1).body).content, /\n\nGot it: http:\/\/kerfuffle\.test\/k\/[\w-]{43}$/)
})

test('odd JSON gets a plain refusal, never a server error', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana')
  const { channel } = await dana.call('POST', '/api/channels', { type: 'slack', target: slackUrl() })
  for (const odd of [{ toString: 1 }, { toString: null, valueOf: null }, [[{ toString: 1 }]], null, 1e999, true, {}]) {
    const replies = [
      await w.browser().call('POST', '/api/login', { email: odd }),
      await w.browser().call('POST', '/api/login/confirm', { token: odd }),
      await dana.call('PATCH', '/api/me', { handle: odd }),
      await dana.call('PATCH', '/api/me', { timezone: odd }),
      await dana.call('POST', '/api/channels', { type: 'telegram', target: odd }),
      await dana.call('POST', '/api/channels', { type: odd, target: odd }),
      await dana.call('POST', `/api/channels/${channel.id}/verify`, { code: odd }),
      await dana.call('PUT', '/api/channels/order', { ids: [odd] }),
      await w.browser().call('POST', '/api/p/dana/send', { body: odd, fromName: odd, loudness: odd }),
      await w.browser().call('POST', '/api/k/nope', { reply: odd }),
    ]
    for (const [i, { status }] of replies.entries()) assert.ok(status >= 400 && status < 500, `request ${i} with ${JSON.stringify(odd)}: ${status}`)
  }
})

/** A text message arriving from Twilio, signed the way its documentation describes. */
function incoming(w, from, text, { token = 'secret', path = '/twilio/sms' } = {}) {
  const fields = { From: from, Body: text, AccountSid: 'AC1', To: '+15550100000' }
  const signed = `${w.config.appUrl}${path}` + Object.keys(fields).sort().map((k) => k + fields[k]).join('')
  return w.browser().raw('POST', '/twilio/sms', {
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-twilio-signature': createHmac('sha1', token).update(signed).digest('base64') },
    body: String(new URLSearchParams(fields)),
  })
}

test('one account cannot spend more than its share of texts and calls, even by signing up again', async (t) => {
  const w = await start(t, { env: { PAID_DAILY_CAP_PER_ACCOUNT: '4' } })
  let dana = await w.member('dana')
  const lee = await w.member('lee')
  const id = await w.connect(dana, 'sms', PHONE) // 1, 2 with the call below
  await w.connect(dana, 'voice', PHONE)
  await dana.call('POST', `/api/channels/${id}/test`) // 3
  w.requests.length = 0
  await w.send(lee, 'dana', 'kerfuffle') // the text is 4, the call is one too many
  await w.pass()
  assert.equal(w.requests.length, 1)
  const reasons = w.db.all("SELECT type, reason FROM deliveries WHERE state = 'failed'").map((d) => ({ ...d }))
  assert.deepEqual(reasons, [{ type: 'voice', reason: 'This page has used up its texts and calls for today.' }])

  await dana.call('DELETE', '/api/me')
  dana = await w.member('dana')
  const add = (b) => b.call('POST', '/api/channels', { type: 'sms', target: '+12125550199', consent: true })
  assert.equal((await add(dana)).error.message, "Couldn't send your code. This page has used up its texts and calls for today.")
  assert.equal((await add(lee)).status, 201, 'other accounts carry on')
  w.time += 25 * HOUR
  await dana.call('POST', '/api/login', { email: 'dana@example.com' })
  assert.equal((await add(await w.member('kim'))).status, 201)
  assert.equal((await start(t)).config.dailyCaps.perAccount, 20)
})

test('the daily email limit stops messages first and keeps room for sign-in links', async (t) => {
  const w = await start(t, { env: { EMAIL_DAILY_CAP: '10' } })
  const pages = ['dana', 'lee', 'kim', 'ann', 'joe']
  for (const page of pages) await w.member(page) // 1 to 5
  for (const page of pages) {
    await w.send(w.browser(), page) // 6 to 8, then refused
    await w.pass()
  }
  assert.equal(w.mails.length, 3)
  assert.equal(w.db.get("SELECT reason FROM deliveries WHERE state = 'failed'").reason, "This server's daily email limit is used up.")
  const login = (email) => w.browser().call('POST', '/api/login', { email })
  assert.equal((await login('a@example.com')).status, 202) // 9
  assert.equal((await login('b@example.com')).status, 202) // 10
  const { status, error } = await login('c@example.com')
  assert.deepEqual([status, error.message], [429, 'This server has sent all the email it may for now. Try again within 24 hours.'])
  w.time += 25 * HOUR
  assert.equal((await login('c@example.com')).status, 202)
})

test('a text saying STOP ends texts and calls to that number for every account, until START', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana')
  const lee = await w.member('lee')
  await w.connect(dana, 'sms', PHONE)
  await w.connect(lee, 'voice', PHONE)
  await w.send(lee, 'dana', 'kerfuffle')
  await w.pass()
  w.requests.length = 0

  const res = await incoming(w, PHONE, ' Stop. ')
  assert.deepEqual([res.status, await res.text()], [200, '<Response/>'])
  await w.pass(6 * MINUTE) // the repeat was still waiting
  assert.equal(w.requests.length, 0)
  const add = (b, type) => b.call('POST', '/api/channels', { type, target: PHONE, consent: true })
  const kim = await w.member('kim')
  for (const type of ['sms', 'voice']) assert.match((await add(kim, type)).error.message, /replied STOP/)
  // Even a row that somehow still counts as verified is refused at the moment of sending.
  w.db.run('UPDATE channels SET verified_at = 1')
  await w.send(dana, 'lee')
  await w.pass()
  assert.equal(w.requests.length, 0)
  assert.equal((await lee.call('GET', '/api/me')).channels[0].verified, false)
  // The list outlives the accounts and never holds the number.
  await dana.call('DELETE', '/api/me')
  w.time += 400 * 24 * HOUR
  w.app.purge()
  const list = w.db.all('SELECT * FROM do_not_contact')
  assert.equal(list.length, 1)
  assert.ok(!JSON.stringify(list).includes(PHONE.slice(2)))

  await incoming(w, PHONE, 'START')
  assert.equal((await add(await w.member('ann'), 'sms')).status, 201)
})

test('a STOP that only Twilio knew about goes on the list too', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana')
  w.respond = () => Response.json({ code: 21610 }, { status: 400 })
  const add = (type) => dana.call('POST', '/api/channels', { type, target: PHONE, consent: true })
  assert.match((await add('sms')).error.message, /replied STOP/)
  w.requests.length = 0
  assert.match((await add('voice')).error.message, /replied STOP/)
  assert.equal(w.requests.length, 0)
})

test('incoming texts must be signed by Twilio', async (t) => {
  const w = await start(t)
  const refused = [await incoming(w, PHONE, 'STOP', { token: 'guess' }), await incoming(w, PHONE, 'STOP', { path: '/twilio/other' }),
    await w.browser().raw('POST', '/twilio/sms', { body: `From=${encodeURIComponent(PHONE)}&Body=STOP` })]
  assert.deepEqual(refused.map((r) => r.status), [403, 403, 403])
  assert.equal(w.db.get('SELECT count(*) AS n FROM do_not_contact').n, 0)
  const off = await start(t, { env: { TWILIO_AUTH_TOKEN: '' } })
  assert.equal((await incoming(off, PHONE, 'STOP', { token: 'x' })).status, 403)
  // The worked example in Twilio's documentation.
  assert.ok(signedByTwilio({ TWILIO_AUTH_TOKEN: '12345' }, 'https://mycompany.com/myapp.php?foo=1&bar=2',
    { CallSid: 'CA1234567890ABCDE', Caller: '+14158675309', Digits: '1234', From: '+14158675309', To: '+18005551212' }, 'RSOYDt4T1cUTdK1PDd93/VVr8B8='))
})

test('stop words are read generously, start words strictly', () => {
  for (const text of ['STOP', 'stop please', 'Stop all', 'STOPALL', 'Unsubscribe!', 'cancel', 'END', 'quit.', 'opt out', 'Opt-out', 'revoke']) assert.equal(optOutWord(text), 'stop', text)
  for (const text of ['start', ' UNSTOP ']) assert.equal(optOutWord(text), 'start', text)
  for (const text of ['Yes, on my way', 'start the car', 'stopping by later', 'ending soon', '', undefined]) assert.equal(optOutWord(text), null, text)
})

test('nobody can call themselves Kerfuffle', async (t) => {
  const w = await start(t)
  const dana = await w.member('dana')
  for (const name of ['Kerfuffle', 'KERFUFFLE Support', 'K e r f u f f l e', 'Ker-fuffle!', 'Kërfüffle', 'Ｋｅｒｆｕｆｆｌｅ', 'KerfuffIe', 'К3rfuffl3', 'Ker\u200bfuffle']) {
    assert.equal((await w.send(w.browser(), 'dana', 'nudge', { fromName: name })).error?.code, 'name_reserved', name)
    assert.equal((await dana.call('PATCH', '/api/me', { name })).error?.code, 'name_reserved', name)
  }
  for (const handle of ['kerfuffle', 'kerfuffle-help', 'ker_fuffle', 'kerfuff1e']) {
    assert.equal((await dana.call('PATCH', '/api/me', { handle })).error?.code, 'handle_taken', handle)
  }
  assert.equal((await dana.call('PATCH', '/api/me', { name: 'Kerry Duffle', handle: 'kerry' })).status, 200)
})

test('one account cannot use up the email everyone shares', async (t) => {
  const w = await start(t, { env: { EMAIL_DAILY_CAP: '100' } })
  await w.member('dana')
  await w.member('lee')
  w.mails.length = 0
  for (let i = 0; i < 40; i++) {
    await w.send(w.browser(), 'dana', 'kerfuffle')
    await w.pass(5 * MINUTE)
  }
  assert.ok(w.mails.length <= 10, `${w.mails.length} of the day's 80 message emails went to one account`)
  const sent = await w.send(w.browser(), 'lee')
  await w.pass()
  assert.equal((await w.status(sent)).deliveries[0].state, 'sent')
})

test('someone signed in without a page typed their own name, so they are marked as a guest', async (t) => {
  const w = await start(t)
  await w.member('dana')
  const lee = await w.member('lee')
  const nameOnMail = async () => {
    await w.send(lee, 'dana', 'nudge', { fromName: 'The Bank' })
    await w.pass()
    return w.mails.at(-1).subject
  }
  assert.equal(await nameOnMail(), 'Lee via Kerfuffle')
  w.db.run("UPDATE users SET handle = NULL, name = '' WHERE handle = 'lee'") // as a new account is before it picks a page
  assert.equal(await nameOnMail(), 'The Bank (guest) via Kerfuffle')
})
