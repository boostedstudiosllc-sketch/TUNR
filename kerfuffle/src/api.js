import { randomInt } from 'node:crypto'
import { mailbox, normaliseEmail, sendEmail } from './channels/email.js'
import { optOutWord, PHONE_CONSENT, signedByTwilio } from './channels/twilio.js'
import { blockedBy, LOUDNESS, plan, statusOf } from './delivery.js'
import { timezoneName } from './quiet.js'
import { asText, cleanText, DAY, hash, HOUR, HttpError, log, looksLikeUs, matchesHash, MINUTE, newId, newToken, PRODUCT, SendError } from './util.js'

const SESSION_DAYS = 30
const MAX_CHANNELS = 10
const RESERVED = new Set(['admin', 'api', 'app', 'help', 'login', 'root', 'security', 'staff', 'support', 'system'])

const iso = (at) => (at ? new Date(at).toISOString() : null)
const bad = (code, message) => new HttpError(400, code, message)

function personName(value) {
  const name = cleanText(value, 'name', 40)
  if (looksLikeUs(name)) throw bad('name_reserved', `That name could pass for ${PRODUCT} itself. Use your own name.`)
  return name
}

export function createRoutes({ db, io, limits, channels, delivery, now }) {
  const viewer = ({ cookie }) => (cookie
    ? db.get('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.hash = ? AND s.expires_at > ?', hash(cookie), now())
    : undefined)

  /** Wraps a handler that needs someone signed in. */
  const signedIn = (handler) => (req) => {
    const user = viewer(req)
    if (!user) throw new HttpError(401, 'signed_out', 'You are signed out. Sign in to do that.')
    return handler(req, user)
  }

  const showUser = (u) => ({
    handle: u.handle, name: u.name, email: u.email, maxLoudness: u.max_loudness, quietStart: u.quiet_start, quietEnd: u.quiet_end,
    timezone: u.timezone, allowGuests: Boolean(u.allow_guests), guestsMayUsePaid: Boolean(u.guests_may_use_paid), paused: Boolean(u.paused),
  })

  // ---- Signing in

  async function login({ body, ip }) {
    const email = normaliseEmail(body.email)
    if (!email) throw bad('bad_email', 'That is not a complete email address, such as dana@example.com.')
    const box = mailbox(email)
    const wait = 'Too many sign-in links for this address.'
    limits.enforce([
      { key: `login:${box}`, max: 5, window: 15 * MINUTE, message: wait },
      // Per connection, so a stranger who uses this up cannot lock the owner out.
      { key: `login-day:${box}:${limits.ipKey(ip)}`, max: 15, window: DAY, message: wait },
      { key: `login-ip:${limits.ipKey(ip)}`, max: 30, window: HOUR, message: 'Too many sign-in links from your connection.' },
      channels.signInCap,
    ])
    const token = newToken()
    const ref = ['landing', 'status', 'ack'].includes(body.ref) ? body.ref : null
    db.run('INSERT INTO login_tokens VALUES (?, ?, ?, ?)', hash(token), email, ref, now() + 15 * MINUTE)
    const link = `${io.appUrl}/login?token=${token}`
    if (!io.mail) {
      log('dev_login_link', { link }) // production refuses to start without a mail server
    } else {
      // Every address gets the same treatment, so a failure says nothing about who has an account.
      await sendEmail(io, email, {
        subject: `Sign in to ${PRODUCT}`,
        text: `Open this link to sign in. It works once, for 15 minutes.\n\n${link}\n\nIf you didn't ask for this, ignore it.`,
      }).catch((e) => { throw new HttpError(502, 'mail_failed', `Couldn't send your sign-in link. ${e.message}`) })
    }
    return { status: 202, json: { ok: true } }
  }

  function createUser({ email, ref }) {
    const user = db.get('INSERT INTO users (id, email, source, created_at) VALUES (?, ?, ?, ?) RETURNING *', newId(), email, ref, now())
    // Opening the link proved the address, so it is ready to use as the first channel.
    const channel = channels.get('email')?.validate(email)
    if (channel) {
      db.run("INSERT INTO channels (id, user_id, type, target, label, position, verified_at) VALUES (?, ?, 'email', ?, ?, 0, ?)",
        newId(), user.id, channel.target, channel.label, now())
    }
    return user
  }

  function confirmLogin({ body, setCookie }) {
    const session = newToken()
    const user = db.tx(() => {
      const login = db.get('DELETE FROM login_tokens WHERE hash = ? AND expires_at > ? RETURNING email, ref', hash(asText(body.token)), now())
      if (!login) throw bad('bad_link', 'This sign-in link has expired or was already used. Ask for a new one.')
      const found = db.get('SELECT * FROM users WHERE email = ?', login.email) ?? createUser(login)
      db.run('INSERT INTO sessions VALUES (?, ?, ?)', hash(session), found.id, now() + SESSION_DAYS * DAY)
      return found
    })
    setCookie(session, (SESSION_DAYS * DAY) / 1000)
    return { user: showUser(user) }
  }

  function logout({ cookie, setCookie }) {
    if (cookie) db.run('DELETE FROM sessions WHERE hash = ?', hash(cookie))
    setCookie('', 0)
    return { ok: true }
  }

  // ---- Your page

  const me = signedIn((_, user) => ({
    user: showUser(user), channels: listChannels(user.id), available: channels.types, phoneConsent: PHONE_CONSENT,
  }))

  const flag = (column, message) => (value) => {
    if (typeof value !== 'boolean') throw bad('bad_setting', message)
    return [column, value ? 1 : 0]
  }
  const clock = (column) => (value) => {
    if (value !== null && (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value))) throw bad('bad_time', 'Quiet hours need times such as 22:00.')
    return [column, value]
  }
  const settings = {
    name: (value) => ['name', personName(value)],
    handle(value) {
      const handle = asText(value).toLowerCase()
      if (!/^[a-z0-9][a-z0-9_-]{1,28}[a-z0-9]$/.test(handle)) {
        throw bad('bad_handle', 'A page address is 3 to 30 letters, digits, dashes or underscores, and starts and ends with a letter or digit.')
      }
      if (RESERVED.has(handle) || looksLikeUs(handle)) throw new HttpError(409, 'handle_taken', 'That page address is reserved. Pick another.')
      return ['handle', handle]
    },
    maxLoudness(value) {
      if (!LOUDNESS.includes(value)) throw bad('bad_loudness', 'Loudness must be nudge, fuss or kerfuffle.')
      return ['max_loudness', value]
    },
    timezone(value) {
      const name = timezoneName(value)
      if (!name) throw bad('bad_timezone', 'That time zone is not one this server knows. Use a name such as Europe/Paris.')
      return ['timezone', name]
    },
    quietStart: clock('quiet_start'),
    quietEnd: clock('quiet_end'),
    allowGuests: flag('allow_guests', 'Allowing guests must be on or off.'),
    guestsMayUsePaid: flag('guests_may_use_paid', 'Letting guests text and call must be on or off.'),
    paused: flag('paused', 'Pausing must be on or off.'),
  }

  const updateMe = signedIn(({ body }, user) => {
    const changes = Object.entries(settings).filter(([field]) => body[field] !== undefined).map(([field, check]) => check(body[field]))
    if (!changes.length) throw bad('nothing_to_change', 'There was nothing to change in that request.')
    const next = { ...user, ...Object.fromEntries(changes) }
    if (Boolean(next.quiet_start) !== Boolean(next.quiet_end)) throw bad('bad_time', 'Quiet hours need both a start and an end.')
    const taken = next.handle && db.get('SELECT 1 FROM users WHERE handle = ? AND id <> ?', next.handle, user.id)
    if (taken) throw new HttpError(409, 'handle_taken', 'Someone already has that page address. Pick another.')
    db.tx(() => {
      for (const [column, value] of changes) db.run(`UPDATE users SET ${column} = ? WHERE id = ?`, value, user.id)
      if (next.paused) delivery.cancel('message_id IN (SELECT id FROM messages WHERE receiver_id = ?)', user.id, 'This page was paused.')
    })
    return { user: showUser(next) }
  })

  const deleteMe = signedIn(({ setCookie }, user) => {
    db.run('DELETE FROM users WHERE id = ?', user.id)
    setCookie('', 0)
    return { ok: true }
  })

  // ---- Your channels

  const showChannel = (c, i) => ({ id: c.id, type: c.type, label: c.label, verified: Boolean(c.verified_at), problem: c.problem, position: i })
  const listChannels = (userId) => db.all('SELECT * FROM channels WHERE user_id = ? ORDER BY position', userId).map(showChannel)
  const oneChannel = (userId, id) => listChannels(userId).find((c) => c.id === id)

  function ownChannel(user, id) {
    const channel = db.get('SELECT * FROM channels WHERE id = ? AND user_id = ?', id, user.id)
    if (!channel) throw new HttpError(404, 'not_found', 'You have no channel like that. It may have been removed.')
    return channel
  }

  const setOrder = (ids) => ids.forEach((id, i) => db.run('UPDATE channels SET position = ? WHERE id = ?', i, id))

  /** New channels go last, but ahead of the automatic sign-up email while that is last: email is the easiest to miss. */
  function insertChannel(user, type, { target, label }) {
    const existing = db.all('SELECT id, type, target FROM channels WHERE user_id = ? ORDER BY position', user.id)
    if (existing.length >= MAX_CHANNELS) throw new HttpError(409, 'too_many_channels', `You have ${MAX_CHANNELS} channels, which is the limit. Remove one first.`)
    const id = newId()
    db.run('INSERT INTO channels (id, user_id, type, target, label, position) VALUES (?, ?, ?, ?, ?, 0)', id, user.id, type, target, label)
    const order = existing.map((c) => c.id)
    const last = existing.at(-1)
    order.splice(last?.type === 'email' && last.target === user.email ? -1 : order.length, 0, id)
    setOrder(order)
    return id
  }

  const addChannel = signedIn(async ({ body, ip }, user) => {
    const adapter = channels.get(body.type)
    if (!adapter) throw bad('bad_channel', 'This server is not set up for that kind of channel.')
    const checked = adapter.validate(body.target, io.env)
    if (!checked) throw bad('bad_target', `That won't work here. Enter ${adapter.hint}.`)
    if (adapter.paid && body.consent !== true) throw bad('consent_needed', 'Tick the box to agree to texts and calls at this number first.')
    const existing = db.get('SELECT id, verified_at FROM channels WHERE user_id = ? AND type = ? AND target = ?', user.id, adapter.type, checked.target)
    if (existing?.verified_at) throw new HttpError(409, 'already_added', 'You already have this channel.')
    const wait = 'Too many codes sent.'
    const to = adapter.type === 'email' ? mailbox(checked.target) : checked.target
    limits.enforce([
      { key: `code:${adapter.type}:${to}`, max: 5, window: HOUR, message: wait },
      // Texts and calls to one number share this. The person there may never have heard of us.
      { key: `code-day:${to}`, max: 10, window: DAY, message: wait },
      { key: `code-user:${user.id}`, max: 15, window: HOUR, message: wait },
      { key: `code-ip:${limits.ipKey(ip)}`, max: 30, window: HOUR, message: wait },
    ])
    const code = String(randomInt(1_000_000)).padStart(6, '0')
    const id = db.tx(() => {
      const channelId = existing?.id ?? insertChannel(user, adapter.type, checked)
      db.run('UPDATE channels SET code_hash = ?, code_expires_at = ?, code_tries = 0 WHERE id = ?', hash(channelId + code), now() + 10 * MINUTE, channelId)
      if (adapter.paid) {
        db.run('INSERT INTO phone_consents (user_id, type, number, wording, agreed_at) VALUES (?, ?, ?, ?, ?)',
          user.id, adapter.type, checked.target, PHONE_CONSENT, now())
      }
      return channelId
    })
    try {
      await channels.dispatch({ type: adapter.type, target: checked.target, owner: user.email }, {
        title: `Your ${PRODUCT} code`, body: `${code} connects this channel. It lasts 10 minutes. If you didn't ask for it, ignore it.`, code, tag: id,
      })
    } catch (e) {
      if (!existing) db.run('DELETE FROM channels WHERE id = ? AND verified_at IS NULL', id)
      throw sendFailed("Couldn't send your code.", e)
    }
    return { status: 201, json: { channel: oneChannel(user.id, id) } }
  })

  const sendFailed = (what, e) => (e instanceof SendError ? new HttpError(502, 'send_failed', `${what} ${e.message}`) : e)

  const verifyChannel = signedIn(({ params, body }, user) => {
    const channel = ownChannel(user, params.id)
    if (channel.verified_at) return { channel: oneChannel(user.id, channel.id) }
    if (!channel.code_hash || channel.code_expires_at <= now()) throw bad('code_expired', 'That code has expired. Ask for a new one.')
    if (channel.code_tries >= 5) throw new HttpError(429, 'too_many_tries', 'Five wrong tries. Ask for a new code.')
    if (!matchesHash(channel.id + asText(body.code).replace(/\s/g, ''), channel.code_hash)) {
      db.run('UPDATE channels SET code_tries = code_tries + 1 WHERE id = ?', channel.id)
      throw bad('wrong_code', "That code doesn't match the one we sent.")
    }
    db.run('UPDATE channels SET verified_at = ?, code_hash = NULL, problem = NULL WHERE id = ?', now(), channel.id)
    return { channel: oneChannel(user.id, channel.id) }
  })

  const testChannel = signedIn(async ({ params }, user) => {
    const channel = ownChannel(user, params.id)
    if (!channel.verified_at) throw new HttpError(409, 'not_verified', 'This channel is not verified yet. Enter its code first.')
    limits.enforce([{ key: `test:${user.id}`, max: 5, window: 10 * MINUTE, message: 'Too many tests.' }])
    try {
      await channels.dispatch({ ...channel, owner: user.email }, { title: `${PRODUCT} test`, body: 'This channel works. Real messages will look like this.', tag: channel.id })
    } catch (e) {
      if (e instanceof SendError) channels.markProblem(channel.id, e)
      throw sendFailed("Couldn't send the test.", e)
    }
    db.run('UPDATE channels SET problem = NULL WHERE id = ?', channel.id)
    return { ok: true }
  })

  const removeChannel = signedIn(({ params }, user) => {
    const { id } = ownChannel(user, params.id)
    db.tx(() => {
      delivery.cancel('channel_id = ?', id, 'This channel was disconnected.')
      db.run('DELETE FROM channels WHERE id = ?', id)
    })
    return { ok: true }
  })

  const orderChannels = signedIn(({ body }, user) => {
    const mine = listChannels(user.id).map((c) => c.id)
    const ids = Array.isArray(body.ids) ? body.ids : []
    if (ids.length !== mine.length || !mine.every((id) => ids.includes(id))) {
      throw new HttpError(409, 'stale_order', 'Your channels changed since this page loaded. Reload and try again.')
    }
    db.tx(() => setOrder(ids))
    return { channels: listChannels(user.id) }
  })

  // ---- Sending

  function receiverFor(handle) {
    const receiver = db.get('SELECT * FROM users WHERE handle = ?', handle.toLowerCase())
    if (!receiver) throw new HttpError(404, 'not_found', 'Nobody has this page address. Check the spelling.')
    return receiver
  }

  /** Verified channels this sender may use. Guests reach sms and voice only if the receiver said so. */
  const reachable = (receiver, isGuest) =>
    db.all('SELECT id, type FROM channels WHERE user_id = ? AND verified_at IS NOT NULL ORDER BY position', receiver.id)
      .filter((c) => channels.get(c.type) && !(isGuest && channels.isPaid(c.type) && !receiver.guests_may_use_paid))

  function publicPage(req) {
    const r = receiverFor(req.params.handle)
    return {
      name: r.name || r.handle, handle: r.handle, maxLoudness: r.max_loudness, allowGuests: Boolean(r.allow_guests), paused: Boolean(r.paused),
      channelTypes: [...new Set(reachable(r, !viewer(req)).map((c) => c.type))],
    }
  }

  function send(req) {
    const { params, body, ip } = req
    const receiver = receiverFor(params.handle)
    const name = receiver.name || receiver.handle
    const sender = viewer(req)
    if (!sender && !receiver.allow_guests) throw new HttpError(401, 'sign_in_required', `${name} only takes messages from people who are signed in.`)
    // The sender's browser picks the status key, so trying again after a dropped connection finds the first copy.
    if (body.statusToken !== undefined && !/^[\w-]{43}$/.test(String(body.statusToken))) throw bad('bad_status_key', 'The key for following this message was malformed. Reload the page and try again.')
    const statusToken = body.statusToken === undefined ? newToken() : String(body.statusToken)
    const sentBefore = db.get('SELECT id FROM messages WHERE receiver_id = ? AND status_hash = ?', receiver.id, hash(statusToken))
    if (sentBefore) return { status: 200, json: { id: sentBefore.id, statusToken } }
    const text = cleanText(body.body, 'message', 280, { lines: true })
    // Signed-in people send under their own name once they have set one.
    const fromName = sender?.name || personName(body.fromName)
    if (!LOUDNESS.includes(body.loudness)) throw bad('bad_loudness', 'Loudness must be nudge, fuss or kerfuffle.')
    if (LOUDNESS.indexOf(body.loudness) > LOUDNESS.indexOf(receiver.max_loudness)) {
      throw bad('too_loud', `The loudest ${name} allows is ${receiver.max_loudness}.`)
    }
    const ipKey = limits.ipKey(ip)
    const senderId = sender?.id ?? null
    if (db.get(blockedBy('?', '?', '?'), receiver.id, senderId, ipKey, senderId)) throw new HttpError(403, 'blocked', `${name} isn't taking messages from you.`)
    if (receiver.paused) throw new HttpError(409, 'paused', `${name} has paused messages.`)
    const targets = reachable(receiver, !sender)
    if (!targets.length) {
      throw new HttpError(409, 'no_channels', `${name} has no channel ${sender ? 'connected yet' : 'open to guests. Sign in to try the others'}.`)
    }
    const who = sender?.id ?? ipKey
    limits.enforce([
      { key: `pair:${receiver.id}:${who}`, max: 5, window: 10 * MINUTE, message: `You have sent ${name} a lot already.` },
      { key: `send-ip:${ipKey}`, max: 20, window: 10 * MINUTE, message: 'Too many messages from your connection.' },
      ...(sender ? [] : [{ key: `guests:${receiver.id}`, max: 20, window: HOUR, message: `${name} has had a lot of messages from guests.` }]),
      { key: `receiver:${receiver.id}`, max: 60, window: HOUR, message: `${name} is getting too many messages right now.` },
    ])

    const id = newId()
    db.tx(() => {
      db.run(`INSERT INTO messages (id, receiver_id, sender_id, ip_key, from_name, body, loudness, status_hash, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, receiver.id, senderId, ipKey, fromName, text, body.loudness, hash(statusToken), now())
      delivery.enqueue(id, plan(receiver, targets, body.loudness, now()))
    })
    return { status: 201, json: { id, statusToken } } // the worker looks every second
  }

  function status({ params, query }) {
    const message = db.get('SELECT * FROM messages WHERE id = ?', params.id)
    if (!message || !matchesHash(query.get('token') ?? '', message.status_hash)) {
      throw new HttpError(404, 'not_found', 'There is no message here. Messages are deleted after 30 days.')
    }
    const rows = db.all('SELECT type, round, state, due_at, changed_at, reason FROM deliveries WHERE message_id = ? ORDER BY due_at, id', message.id)
    return {
      state: statusOf(message, rows), ackedAt: iso(message.acked_at), reply: message.reply,
      deliveries: rows.map((r) => ({ type: r.type, state: r.state, at: iso(r.state === 'waiting' ? r.due_at : r.changed_at), reason: r.reason, round: r.round })),
    }
  }

  // ---- Receiving

  const MESSAGE = `SELECT m.*, s.handle AS from_handle, r.handle AS own_handle
    FROM messages m JOIN users r ON r.id = m.receiver_id LEFT JOIN users s ON s.id = m.sender_id`
  const showMessage = (m) => ({
    fromName: m.from_name, fromHandle: m.from_handle, body: m.body, state: m.acked_at ? 'acked' : 'open', ackedAt: iso(m.acked_at), reply: m.reply,
  })

  const inbox = signedIn((_, user) => ({
    messages: db.all(`${MESSAGE} WHERE m.receiver_id = ? ORDER BY m.created_at DESC LIMIT 50`, user.id)
      .map((m) => ({ id: m.id, ...showMessage(m), loudness: m.loudness, createdAt: iso(m.created_at) })),
  }))

  function ownMessage(user, id) {
    const message = db.get('SELECT * FROM messages WHERE id = ? AND receiver_id = ?', id, user.id)
    if (!message) throw new HttpError(404, 'not_found', 'This message is not in your inbox. Messages are deleted after 30 days.')
    return message
  }

  function messageByLink(token) {
    const message = db.get(`${MESSAGE} WHERE m.id = (SELECT message_id FROM ack_links WHERE hash = ?)`, hash(token))
    if (!message) throw new HttpError(404, 'not_found', 'This link no longer works. Messages are deleted after 30 days.')
    return message
  }

  function gotIt(messageId, body) {
    const { acked_at: ackedAt, reply } = delivery.ack(messageId, cleanText(body.reply, 'reply', 280, { lines: true, optional: true }))
    return { state: 'acked', ackedAt: iso(ackedAt), reply }
  }

  /** Someone pressed a key during a call. Pressing 1 is the spoken "Got it". */
  function pressedKey({ params, body }) {
    const message = messageByLink(params.token)
    if (body.Digits === '1') delivery.ack(message.id, null)
    return { xml: `<Response><Say>${body.Digits === '1' ? 'Got it. We will stop.' : 'Goodbye.'}</Say></Response>` }
  }

  /** Someone texted our number. Twilio itself answers STOP and START; we keep our own list so calls stop too. */
  function textReceived({ body, headers }) {
    if (!signedByTwilio(io.env, `${io.appUrl}/twilio/sms`, body, headers['x-twilio-signature'])) {
      throw new HttpError(403, 'bad_signature', 'This request was not signed by our phone provider.')
    }
    const word = body.From && optOutWord(body.Body)
    if (word === 'stop') channels.stopPhone(body.From)
    if (word === 'start') channels.startPhone(body.From)
    return { xml: '<Response/>' }
  }

  const block = signedIn(({ params }, user) => {
    const m = ownMessage(user, params.id)
    db.tx(() => {
      if (!db.get('SELECT 1 FROM blocks WHERE user_id = ? AND sender_id IS ? AND ip_key = ?', user.id, m.sender_id, m.ip_key)) {
        db.run('INSERT INTO blocks VALUES (?, ?, ?, ?, ?, ?)', newId(), user.id, m.sender_id, m.ip_key, m.from_name, now())
      }
      delivery.cancel(`message_id IN (SELECT id FROM messages m WHERE receiver_id = ?
        AND EXISTS (${blockedBy('m.receiver_id', 'm.sender_id', 'm.ip_key')}))`, user.id, null)
    })
    return { ok: true }
  })

  const listBlocks = signedIn((_, user) => ({
    blocks: db.all('SELECT * FROM blocks WHERE user_id = ? ORDER BY created_at DESC', user.id)
      .map((b) => ({ id: b.id, fromName: b.from_name, createdAt: iso(b.created_at) })),
  }))

  const unblock = signedIn(({ params }, user) => {
    const { changes } = db.run('DELETE FROM blocks WHERE id = ? AND user_id = ?', params.id, user.id)
    if (!changes) throw new HttpError(404, 'not_found', 'That block was already removed.')
    return { ok: true }
  })

  function pushKey() {
    if (!channels.get('push')) throw new HttpError(404, 'not_configured', 'This server is not set up for browser notifications.')
    return { key: io.env.VAPID_PUBLIC_KEY }
  }

  /** The send page, with the name filled in so a shared link previews properly. */
  function sendPage({ params }) {
    const user = db.get('SELECT name, handle FROM users WHERE handle = ?', params.handle.toLowerCase())
    const handle = user?.handle ?? params.handle
    return { page: '/send', status: user ? 200 : 404, vars: { NAME: user?.name || handle, HANDLE: handle } }
  }

  return [
    ['GET /healthz', () => ({ ok: Boolean(db.get('SELECT 1 AS ok').ok) })],
    ['GET /login', () => ({ page: '/login' })],
    ['GET /@:handle', sendPage],
    ['GET /k/:token', () => ({ page: '/ack' })],
    ['POST /twilio/k/:token', pressedKey],
    ['POST /twilio/sms', textReceived],

    ['POST /api/login', login],
    ['POST /api/login/confirm', confirmLogin],
    ['POST /api/logout', logout],
    ['GET /api/me', me],
    ['PATCH /api/me', updateMe],
    ['DELETE /api/me', deleteMe],

    ['POST /api/channels', addChannel],
    ['PUT /api/channels/order', orderChannels],
    ['POST /api/channels/:id/verify', verifyChannel],
    ['POST /api/channels/:id/test', testChannel],
    ['DELETE /api/channels/:id', removeChannel],
    ['GET /api/push-key', pushKey],

    ['GET /api/p/:handle', publicPage],
    ['POST /api/p/:handle/send', send],
    ['GET /api/status/:id', status],

    ['GET /api/inbox', inbox],
    ['POST /api/inbox/:id/ack', signedIn(({ params, body }, user) => gotIt(ownMessage(user, params.id).id, body))],
    ['POST /api/inbox/:id/block', block],
    ['GET /api/blocks', listBlocks],
    ['DELETE /api/blocks/:id', unblock],
    ['GET /api/k/:token', ({ params }) => {
      const m = messageByLink(params.token)
      return { ...showMessage(m), handle: m.own_handle }
    }],
    ['POST /api/k/:token', ({ params, body }) => gotIt(messageByLink(params.token).id, body)],
  ]
}
