import { createServer } from 'node:http'
import nodemailer from 'nodemailer'
import { createRoutes } from './api.js'
import { createChannels } from './channels/index.js'
import { openDb } from './db.js'
import { createDelivery } from './delivery.js'
import { createHandler } from './http.js'
import { createLimits } from './limits.js'
import { DAY, HOUR, log } from './util.js'

const KEEP_MESSAGES = 30 * DAY

/** Wires everything together. Tests pass their own clock, fetch and mail transport. */
export function createApp(config, { now = Date.now, fetch = globalThis.fetch, mail = mailer(config.env.SMTP_URL) } = {}) {
  const db = openDb(config.dbPath)
  const io = { env: config.env, appUrl: config.appUrl, fetch, mail }
  const limits = createLimits(db, now)
  const channels = createChannels(config, io, limits, db, now)
  const delivery = createDelivery({ db, channels, appUrl: config.appUrl, now })
  const routes = createRoutes({ db, io, limits, channels, delivery, now })
  const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, createHandler({ routes, ...config }))

  function purge() {
    const time = now()
    db.run('DELETE FROM login_tokens WHERE expires_at < ?', time)
    db.run('DELETE FROM sessions WHERE expires_at < ?', time)
    db.run('DELETE FROM hits WHERE at < ?', time - DAY)
    db.run('DELETE FROM messages WHERE created_at < ?', time - KEEP_MESSAGES)
  }
  purge()
  const purging = setInterval(() => {
    try {
      purge()
    } catch (e) {
      log('purge_failed', { error: e.message })
    }
  }, HOUR)

  return {
    db, delivery, server, purge,
    /** Finishes open requests and sends, then closes the database. */
    async close() {
      clearInterval(purging)
      const closed = new Promise((resolve) => server.close(resolve))
      server.closeIdleConnections()
      await closed
      await delivery.stop()
      db.close()
    },
  }
}

function mailer(smtpUrl) {
  if (!smtpUrl) return null
  const url = new URL(smtpUrl)
  for (const option of ['connectionTimeout', 'greetingTimeout', 'socketTimeout']) url.searchParams.set(option, '10000')
  return nodemailer.createTransport(url.href)
}
