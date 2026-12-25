import { createHmac, timingSafeEqual } from 'node:crypto'
import { escapeHtml, PRODUCT } from '../util.js'
import { plainText, post } from './post.js'

const account = (env) => Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM)
const REPLIED_STOP = 21610

export const PHONE_CONSENT = `I agree to get automated texts and calls from ${PRODUCT} at this number, carrying messages people send me. `
  + 'The number is mine. Message and data rates may apply. I can reply STOP to a text, or remove the number here, at any time.'

// +1 is shared by the US, Canada, premium lines (900) and Caribbean countries that cost far more and attract toll fraud.
const NOT_US_OR_CANADA = /^\+1(242|246|264|268|284|345|441|473|649|658|664|721|758|767|784|809|829|849|868|869|876|900)/

function validate(value, env) {
  const target = typeof value === 'string' ? value.replace(/[\s().-]/g, '') : ''
  // Only listed countries: calling premium numbers abroad is how phone APIs get robbed.
  const prefixes = (env.PHONE_PREFIXES || '+1').split(',').map((p) => p.trim()).filter(Boolean)
  const ok = /^\+[1-9]\d{7,14}$/.test(target) && prefixes.some((p) => target.startsWith(p) && !(p === '+1' && NOT_US_OR_CANADA.test(target)))
  return ok && { target, label: `•••• ${target.slice(-4)}` }
}

const hint = 'a full phone number with a country code this server supports, such as +1 555 010 0199'

const create = (io, resource, fields) =>
  post(io, 'The phone provider', `https://api.twilio.com/2010-04-01/Accounts/${io.env.TWILIO_ACCOUNT_SID}/${resource}.json`, {
    headers: { authorization: `Basic ${Buffer.from(`${io.env.TWILIO_ACCOUNT_SID}:${io.env.TWILIO_AUTH_TOKEN}`).toString('base64')}` },
    body: new URLSearchParams(fields),
    stopCode: REPLIED_STOP,
  })

/** Twilio signs the exact address it was given followed by every field in name order. */
export function signedByTwilio(env, url, fields, signature = '') {
  if (!env.TWILIO_AUTH_TOKEN) return false
  const text = url + Object.keys(fields).sort().map((name) => name + fields[name]).join('')
  const expected = Buffer.from(createHmac('sha1', env.TWILIO_AUTH_TOKEN).update(text).digest('base64'))
  const given = Buffer.from(signature)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

/** 'stop', 'start' or null. Generous about stopping ("Stop please"), strict about starting again. */
export function optOutWord(text = '') {
  const words = text.toLowerCase().replace(/[^\p{L}]+/gu, ' ').trim()
  if (/^(stop|stopall|unsubscribe|cancel|end|quit|revoke|opt ?out)( |$)/.test(words)) return 'stop'
  return /^(start|unstop)$/.test(words) ? 'start' : null
}

const EMOJI = /[\p{Extended_Pictographic}\p{Regional_Indicator}\u{1f3fb}-\u{1f3ff}\u200d\u20e3\ufe0e\ufe0f]/gu
const PLAIN = { '‘': "'", '’': "'", '“': '"', '”': '"', '–': '-', '—': '-', '…': '...', '\u00a0': ' ' }

/** One emoji or curly quote more than doubles the price of a text, so both go. Other alphabets are kept. */
export const cheapText = (text) =>
  text.replace(EMOJI, '').replace(/[‘’“”–—…\u00a0]/g, (c) => PLAIN[c]).replace(/ {2,}/g, ' ').trim()

export const sms = {
  type: 'sms', paid: true, configured: account, validate, hint,
  send(target, msg, io) {
    const text = plainText({ ...msg, title: cheapText(msg.title), body: cheapText(msg.body) || '(only emoji)' })
    // The code is always the first text a number gets.
    return create(io, 'Messages', { To: target, From: io.env.TWILIO_FROM, Body: msg.code ? `${text}\nReply STOP to opt out.` : text })
  },
}

const spell = (digits) => [...digits.replace(/\D/g, '')].join(', ')

export const voice = {
  type: 'voice', paid: true, validate, hint,
  configured: (env) => account(env) && Boolean(env.VOICE_CONTACT_NUMBER),
  send(target, msg, io) {
    const say = (text) => `<Say>${escapeHtml(text)}</Say><Pause length="1"/>`
    const hello = say(`This is ${PRODUCT}, an automated call.`)
    const words = say(msg.code ? `Your code is ${spell(msg.code)}.` : `${msg.title}. ${msg.body}`)
    const bye = say(`To reach the people who run this service, call ${spell(io.env.VOICE_CONTACT_NUMBER)}.`)
    const middle = msg.token
      ? `<Gather numDigits="1" timeout="8" action="${escapeHtml(`${io.appUrl}/twilio/k/${msg.token}`)}">${words}${say('Press 1 for got it.')}${words}${bye}</Gather>`
      : words + words + bye
    return create(io, 'Calls', { To: target, From: io.env.TWILIO_FROM, Twiml: `<Response>${hello}${middle}</Response>` })
  },
}
