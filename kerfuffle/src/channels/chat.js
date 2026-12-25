import { asText } from '../util.js'
import { plainText, post, webhookUrl } from './post.js'

export const slack = {
  type: 'slack',
  configured: () => true,
  hint: 'a Slack incoming webhook address, starting https://hooks.slack.com/services/',
  validate(value) {
    const target = webhookUrl(value, ['hooks.slack.com'], /^\/services\/\w+\/\w+\/\w+$/)
    return target && { target, label: `Slack webhook ••••${target.slice(-4)}` }
  },
  send(target, msg, io) {
    // Escaping these three also disarms <!channel> and disguised links.
    const text = plainText(msg).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    return post(io, 'Slack', target, { json: { text, unfurl_links: false, unfurl_media: false }, webhook: true })
  },
}

export const discord = {
  type: 'discord',
  configured: () => true,
  hint: 'a Discord webhook address, starting https://discord.com/api/webhooks/',
  validate(value) {
    const target = webhookUrl(value, ['discord.com', 'discordapp.com'], /^\/api\/webhooks\/\d+\/[\w-]+$/)
    return target && { target, label: `Discord webhook ••••${target.slice(-4)}` }
  },
  // Without the escape, [Got it](https://elsewhere) would show as a link that hides where it goes.
  send: (target, msg, io) =>
    post(io, 'Discord', target, { json: { content: plainText(msg).replace(/[\\[]/g, '\\$&'), allowed_mentions: { parse: [] } }, webhook: true }),
}

export const telegram = {
  type: 'telegram',
  configured: (env) => Boolean(env.TELEGRAM_BOT_TOKEN),
  hint: 'your numeric Telegram chat ID, after you have sent our bot a message',
  validate(value) {
    const target = asText(value).trim()
    // Positive numbers are private chats; groups are negative and never agreed as a whole.
    return /^[1-9]\d{3,15}$/.test(target) && { target, label: `Telegram ••••${target.slice(-4)}` }
  },
  send: (target, msg, io) =>
    post(io, 'Telegram', `https://api.telegram.org/bot${io.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      json: { chat_id: target, text: plainText(msg), link_preview_options: { is_disabled: true } },
    }),
}

export const ntfy = {
  type: 'ntfy',
  configured: () => true,
  hint: 'an ntfy topic: 8 to 64 letters, digits, dashes or underscores, and hard to guess',
  validate(value) {
    const target = typeof value === 'string' ? value.trim() : ''
    return /^[\w-]{8,64}$/.test(target) && { target, label: `ntfy ${target.slice(0, 2)}••••` }
  },
  send: (target, msg, io) =>
    post(io, 'ntfy', 'https://ntfy.sh/', {
      json: { topic: target, title: msg.title, message: msg.body, priority: 4, ...(msg.link && { click: msg.link, actions: [{ action: 'view', label: 'Got it', url: msg.link }] }) },
    }),
}
