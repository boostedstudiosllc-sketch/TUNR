# Kerfuffle

One message. Every channel. At once. Until they say "Got it".

You make a page, `/@you`, and connect the ways you can be reached: browser notifications, email, text, phone call,
Slack, Discord, Telegram, ntfy. People send to your page and never see a number or address. One tap on "Got it",
from any channel, stops everything still waiting and tells the sender.

- **nudge**: your first channel only.
- **fuss**: every channel, one a minute, until "Got it".
- **kerfuffle**: every channel at once, then once more after five minutes.

You set the loudest level you allow, quiet hours, and whether people without an account may write.

## Run it locally

Needs Node 22.13 or newer.

```sh
npm ci
npm start
```

Open http://localhost:3000. With no mail server set, the sign-in link is printed in the terminal, on the line that says
`dev_login_link`. Add a `log` channel to see messages printed there too. `npm test` runs the tests; they never contact a real service.

## Channels

Copy `.env.example` to `.env`. A channel appears in the app only once it is set up.

| Channel | Set | Notes |
|---|---|---|
| Slack, Discord, ntfy | nothing | People paste a webhook address, or an ntfy topic name |
| Email | `SMTP_URL`, `MAIL_FROM` | Also sends the sign-in links |
| Browser notifications | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Make a pair with `npx web-push generate-vapid-keys` |
| Telegram | `TELEGRAM_BOT_TOKEN` | People message your bot first, then enter their numeric chat ID |
| Text | the three `TWILIO_` settings | Costs money |
| Phone call | the same, plus `VOICE_CONTACT_NUMBER` | Costs money. Pressing 1 is "Got it" |

Every channel must be confirmed with a six-digit code before it can receive anything. (The sign-up email is confirmed by the
sign-in link.) To turn a channel off, remove its settings and restart.

Before you turn on texts or calls:

1. In Twilio, set your number's "A message comes in" webhook to `https://your.address/twilio/sms`, method POST. A person who texts STOP then gets
   no texts or calls from any account, until they text START. Without this webhook, START is never heard and a STOP cannot be undone.
2. Set a spending limit in Twilio itself: a prepaid balance with auto-recharge off, and a usage alert. Our caps are the first fence, not the only one.
3. Check `PHONE_PREFIXES`, `SMS_DAILY_CAP`, `VOICE_DAILY_CAP` and `PAID_DAILY_CAP_PER_ACCOUNT`. Codes, tests and retries all count.

## Deploy

One always-on server with a disk that survives restarts. Not serverless, and not two copies.

1. Set `NODE_ENV=production`, `APP_URL=https://your.address`, `SMTP_URL` and `MAIL_FROM`. The server will not start without them.
2. Put an HTTPS proxy in front, and set `TRUST_PROXY` to the number of proxies you run (usually 1). If this is wrong, the per-visitor limits are wrong.
   Make sure the app's own port can be reached only through the proxy (set `HOST=127.0.0.1` if both run on one machine, or use a firewall).
   Anyone who can reach it directly can fake their address and dodge limits and blocks.
3. Point `DB_PATH` at the lasting disk. The database is created and updated at start.
   Keep that folder private to the account that runs the app (`chmod 700`), and the backups too: they hold phone numbers, webhook addresses and messages.
4. Run `npm ci --omit=dev`, then `node server.js` from this folder. Run it directly, not through `npm`, so it gets the stop signal and can finish what it is sending.
5. Check `/healthz`. Back up nightly with `sqlite3 app.db ".backup copy.db"`; copying the file while the server runs can miss recent writes.

## Honest limitations

- **A message can arrive twice.** If the server dies, or a provider goes quiet, between sending and hearing back, we send again. We chose a rare repeat over a lost message.
- **"Sent" means the provider accepted it.** It does not mean it arrived or was seen. Only "Got it" means that.
- **Not for emergencies.** Networks, spam filters and silent modes all get a say.
- **A failure can delay a send.** Up to two retries, 15 and 60 seconds apart. After a crash, a message caught mid-send waits up to a minute.
- **Guests are only as real as the name they type.** They are marked "(guest)". Blocking one blocks everyone on that internet connection, signed-in people included, so it can catch a housemate or a whole office. The person blocked can also move to another connection.
- **Channel addresses and messages are not encrypted in the database.** Protect the disk. Only sign-in, "Got it" and status tokens are hashed. Messages are deleted after 30 days.
- **The server's daily caps are shared.** One account cannot use up the day's texts, but several could. Free channels carry on. Email has a cap too (`EMAIL_DAILY_CAP`): one page may use a tenth of it, and a fifth is kept for sign-in links.
- **Senders have to look.** "Got it" and any reply show on the sender's status page only; nothing is sent to them.
- **Browser notifications to Microsoft Edge** go to any host under `notify.windows.com`, because Microsoft uses many. Every other provider is matched by exact host.
- **The STOP list is scrambled with a key kept in the same database.** Someone who steals the whole database could work the numbers out.
- **ntfy topics are public.** Anyone who guesses the name can read them.
- **Phone consent records** (number, wording, time) are deleted with the account. Ask a lawyer whether you must keep them longer.
- **Texting people in the US** needs carrier registration with Twilio first.

## Code map

`server.js` starts and stops. `src/api.js` is every route, `src/delivery.js` the queue, `src/channels/` one adapter per provider,
`src/http.js` security headers, cross-site checks and files, `src/db.js` the tables. `public/` is plain HTML, CSS and JavaScript with no build step.
The product's name on the server is one constant, `PRODUCT` in `src/util.js`.
