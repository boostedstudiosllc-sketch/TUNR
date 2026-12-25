import { generateRequestDetails } from 'web-push'
import { SendError } from '../util.js'
import { httpsUrl, post } from './post.js'

const HOSTS = ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com']
// Microsoft gives every region its own host under this one domain.
const allowed = (host) => HOSTS.includes(host) || host.endsWith('.notify.windows.com')
const KEY = /^[\w-]{16,200}=*$/

export default {
  type: 'push',
  configured: (env) => Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY),
  hint: 'a notification subscription from a current browser',
  validate(value) {
    const { endpoint, keys } = value ?? {}
    const url = httpsUrl(endpoint)
    if (!url || url.href.length > 1000 || !allowed(url.hostname)) return null
    if (typeof keys?.p256dh !== 'string' || typeof keys.auth !== 'string' || !KEY.test(keys.p256dh) || !KEY.test(keys.auth)) return null
    return { target: JSON.stringify({ endpoint: url.href, keys: { p256dh: keys.p256dh, auth: keys.auth } }), label: 'Browser notifications' }
  },
  send(target, msg, io) {
    const payload = { title: msg.title, body: msg.body, url: msg.token ? `/k/${msg.token}` : '/app', tag: msg.tag, code: msg.code }
    let request
    try {
      request = generateRequestDetails(JSON.parse(target), JSON.stringify(payload), {
        TTL: 3600,
        urgency: 'high',
        vapidDetails: {
          subject: io.appUrl.startsWith('https:') ? io.appUrl : 'mailto:dev@example.com',
          publicKey: io.env.VAPID_PUBLIC_KEY,
          privateKey: io.env.VAPID_PRIVATE_KEY,
        },
      })
    } catch {
      throw new SendError('This browser subscription is damaged. Connect the browser again.', { gone: true })
    }
    const { 'Content-Length': _, ...headers } = request.headers
    return post(io, 'The push service', request.endpoint, { headers, body: request.body, webhook: true })
  },
}
