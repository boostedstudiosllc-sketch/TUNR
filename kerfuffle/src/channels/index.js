import { DAY, log, SendError } from '../util.js'
import { discord, ntfy, slack, telegram } from './chat.js'
import email, { mailbox } from './email.js'
import { plainText, STOPPED, TIMEOUT } from './post.js'
import push from './push.js'
import { sms, voice } from './twilio.js'

/** Development only: prints instead of sending. */
const logAdapter = {
  type: 'log',
  configured: (env) => env.NODE_ENV !== 'production',
  hint: 'any name',
  validate: (value) => typeof value === 'string' && /^[\w -]{1,40}$/.test(value) && { target: value, label: `Log: ${value}` },
  send: async (target, msg) => log('dev_channel', { channel: target, text: plainText(msg) }),
}

const ALL = [push, email, sms, voice, slack, discord, telegram, ntfy, logAdapter]

const EMAIL_CAP = 'cap:email'

/** The channels this server is set up for, and the single way anything is sent through one. */
export function createChannels({ env, dailyCaps }, io, limits, db, now) {
  const adapters = new Map(ALL.filter((a) => a.configured(env)).map((a) => [a.type, a]))

  /** The holder of a phone replied STOP: no texts or calls there again, whichever account asks. */
  function stopPhone(number) {
    db.run('INSERT OR IGNORE INTO do_not_contact VALUES (?, ?)', limits.phoneKey(number), now())
    db.run("UPDATE channels SET problem = ?, verified_at = NULL WHERE type IN ('sms', 'voice') AND target = ?", STOPPED, number)
  }

  /** The daily limits a send counts towards. Codes, tests and retries come through here too. */
  function caps({ paid, type }, owner) {
    if (paid) {
      return [
        // By mailbox, so deleting the account and signing up again does not start a new day.
        { key: `paid:${mailbox(owner)}`, max: dailyCaps.perAccount, window: DAY, message: 'This page has used up its texts and calls for today.' },
        { key: `cap:${type}`, max: dailyCaps[type], window: DAY, message: `This server's daily ${type} limit is used up.` },
      ]
    }
    if (type === 'email') {
      return [
        { key: `email:${mailbox(owner)}`, max: Math.ceil(dailyCaps.email * 0.1), window: DAY, message: 'This page has used up its email for today.' },
        // Sign-in links count towards the same total but may use all of it, so messages cannot lock people out.
        { key: EMAIL_CAP, max: Math.floor(dailyCaps.email * 0.8), window: DAY, message: "This server's daily email limit is used up." },
      ]
    }
    return []
  }

  return {
    types: [...adapters.keys()],
    get: (type) => adapters.get(type),
    isPaid: (type) => Boolean(adapters.get(type)?.paid),

    /** Tells the owner what is wrong. A connection that is gone must be verified again before it is used. */
    markProblem(id, { message, gone }) {
      db.run('UPDATE channels SET problem = ?, verified_at = CASE WHEN ? THEN NULL ELSE verified_at END WHERE id = ?', message, gone ? 1 : 0, id)
    },

    stopPhone,
    /** START undoes STOP. The channel itself must still be verified again. */
    startPhone: (number) => db.run('DELETE FROM do_not_contact WHERE key = ?', limits.phoneKey(number)),

    /** The rule for a sign-in link, which may use the whole email limit. */
    signInCap: { key: EMAIL_CAP, max: dailyCaps.email, window: DAY, message: 'This server has sent all the email it may for now.' },

    /** Resolves only once the provider accepted the message; otherwise throws a SendError. `owner` is the account's email. */
    async dispatch({ type, target, owner }, msg) {
      const adapter = adapters.get(type)
      if (!adapter) throw new SendError(`This server is no longer set up for ${type}.`)
      if (adapter.paid && db.get('SELECT 1 FROM do_not_contact WHERE key = ?', limits.phoneKey(target))) throw new SendError(STOPPED, { gone: true })
      const full = limits.take(caps(adapter, owner))
      if (full) throw new SendError(full.message)
      let timer
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new SendError('The provider took too long to answer.', { retry: true })), TIMEOUT + 2000)
      })
      try {
        await Promise.race([adapter.send(target, msg, io), timeout])
      } catch (e) {
        if (e.gone && adapter.paid) stopPhone(target) // Twilio remembers a STOP we never heard about
        if (e instanceof SendError) throw e
        log('adapter_crashed', { type, error: e.name })
        throw new SendError('Something broke on our side while sending.', { retry: true })
      } finally {
        clearTimeout(timer)
      }
    },
  }
}
