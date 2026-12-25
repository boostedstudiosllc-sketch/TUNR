import { escapeHtml, PRODUCT, SendError } from '../util.js'
import { plainText } from './post.js'

const ADDRESS = /^[^\s@<>(),;:\\"[\]]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/

export const normaliseEmail = (value) => {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : ''
  return email.length <= 254 && ADDRESS.test(email) ? email : null
}

/** The mailbox behind an address, for limits only: a+1@ and a+2@ are one person, and Gmail ignores dots. */
export function mailbox(email) {
  const [name, domain] = email.split('@')
  const base = name.split('+')[0]
  return /^(gmail|googlemail)\.com$/.test(domain) ? `${base.replaceAll('.', '')}@gmail.com` : `${base}@${domain}`
}

export async function sendEmail(io, to, { subject, text, html }) {
  try {
    const info = await io.mail.sendMail({ from: io.env.MAIL_FROM, to: { name: '', address: to }, subject, text, html })
    if (info.rejected?.length) throw Object.assign(new Error(), { responseCode: 550 })
  } catch (e) {
    const code = e.responseCode
    if (code >= 500) throw new SendError(`The mail server refused it (error ${code}).`)
    throw new SendError(code ? `The mail server is busy (error ${code}).` : "Couldn't reach the mail server.", { retry: true })
  }
}

export default {
  type: 'email',
  configured: (env) => Boolean(env.SMTP_URL && env.MAIL_FROM),
  hint: 'an email address, such as dana@example.com',
  validate(value) {
    const target = normaliseEmail(value)
    return target && { target, label: target.replace(/^(.).*(@.*)$/, '$1•••$2') }
  },
  send(target, msg, io) {
    const button = msg.link
      ? `<p><a href="${escapeHtml(msg.link)}" style="display:inline-block;background:#d7301f;color:#fff;padding:14px 28px;font-weight:bold;text-decoration:none">Got it</a></p>`
      : ''
    const note = `You get this because you connected this address to ${PRODUCT}. Change that at ${io.appUrl}/app`
    return sendEmail(io, target, {
      subject: msg.title,
      text: `${plainText(msg)}\n\n${note}`,
      html: `<div style="font:16px/1.5 Helvetica,Arial,sans-serif;max-width:32em"><p><strong>${escapeHtml(msg.title)}</strong></p>`
        + `<p style="font-size:20px;white-space:pre-line">${escapeHtml(msg.body)}</p>${button}<p style="font-size:13px;color:#666">${escapeHtml(note)}</p></div>`,
    })
  },
}
