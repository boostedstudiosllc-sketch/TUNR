import { generateVAPIDKeys } from 'web-push'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import { MINUTE } from '../src/util.js'

process.env.LOG = 'off'
export const APP_URL = 'http://kerfuffle.test'
export const SECOND = 1000
export { MINUTE }
const vapid = generateVAPIDKeys()

/** A whole server with a fake clock, fake providers and a fake mail server. Nothing leaves the process. */
export async function start(t, { env = {}, at = '2026-06-01T12:00:00Z', dbPath = ':memory:' } = {}) {
  const world = { time: Date.parse(at), requests: [], mails: [], respond: () => new Response('ok'), mailFails: null }
  const fetchStub = async (url, options) => {
    const request = { url: String(url), ...options }
    world.requests.push(request)
    return world.respond(request)
  }
  const mail = {
    async sendMail(message) {
      if (world.mailFails) throw world.mailFails
      world.mails.push(message)
      return { rejected: [] }
    },
  }
  const config = loadConfig({
    APP_URL, DB_PATH: dbPath, TRUST_PROXY: '1', SMTP_URL: 'smtp://localhost', MAIL_FROM: 'hi@kerfuffle.test',
    TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 'secret', TWILIO_FROM: '+15550100000', VOICE_CONTACT_NUMBER: '+1 555 010 0001', TELEGRAM_BOT_TOKEN: 'bot1',
    VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, ...env,
  })
  const app = createApp(config, { now: () => world.time, fetch: fetchStub, mail })
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${app.server.address().port}`
  let closed = false
  world.close = async () => {
    if (!closed) { closed = true; app.server.closeAllConnections(); await app.close() }
  }
  t.after(world.close)

  let ips = 0
  /** A browser with its own cookie and address. */
  world.browser = (ip = `203.0.113.${++ips}`) => {
    const browser = { ip, cookie: '' }
    browser.raw = (method, path, { headers = {}, body } = {}) =>
      fetch(base + path, { method, body, redirect: 'manual', headers: { 'x-forwarded-for': browser.ip, cookie: browser.cookie, ...headers } })
    browser.call = async (method, path, body) => {
      const write = method !== 'GET'
      const res = await browser.raw(method, path, {
        headers: write ? { origin: APP_URL, 'content-type': 'application/json' } : {},
        body: write ? JSON.stringify(body ?? {}) : undefined,
      })
      const cookie = res.headers.get('set-cookie')
      if (cookie) browser.cookie = cookie.split(';')[0]
      return { status: res.status, headers: res.headers, ...(await res.json()) }
    }
    return browser
  }

  /** Signs up, claims a page and returns the browser. The sign-up email is the first channel. */
  world.member = async (handle, settings = {}) => {
    const browser = world.browser()
    const email = `${handle}@example.com`
    await browser.call('POST', '/api/login', { email })
    await browser.call('POST', '/api/login/confirm', { token: tokenIn(world.mails.pop().text) })
    const { user } = await browser.call('PATCH', '/api/me', { handle, name: handle[0].toUpperCase() + handle.slice(1), ...settings })
    if (user?.handle !== handle) throw new Error('sign-up failed')
    return browser
  }

  world.connect = async (browser, type, target) => {
    const { channel, error } = await browser.call('POST', '/api/channels', { type, target, consent: true })
    if (error) throw new Error(error.message)
    const { body, headers } = world.requests.pop()
    const fields = headers['content-type'] === 'application/json' ? Object.values(JSON.parse(body)) : [...body.values()]
    const [code] = /\b\d{6}\b/.exec(fields.join('\n').replace(/(\d), (?=\d)/g, '$1')) // calls spell digits out
    await browser.call('POST', `/api/channels/${channel.id}/verify`, { code })
    return channel.id
  }

  world.send = (browser, handle, loudness = 'nudge', extra = {}) =>
    browser.call('POST', `/api/p/${handle}/send`, { body: 'Call me', fromName: 'Sam', loudness, ...extra })

  world.status = (sent) => world.browser().call('GET', `/api/status/${sent.id}?token=${sent.statusToken}`)

  /** Moves the clock and lets the worker run. */
  world.pass = async (ms = 0) => {
    world.time += ms
    await app.delivery.tick()
  }
  return Object.assign(world, { app, db: app.db, config })
}

export const tokenIn = (text) => /(?:token=|\/k\/)([\w-]{43})/.exec(text)[1]
export const slackUrl = (n = 1) => `https://hooks.slack.com/services/T${n}/B${n}/secret${n}`
export const discordUrl = (n = 1) => `https://discord.com/api/webhooks/${n}/secret-${n}`
