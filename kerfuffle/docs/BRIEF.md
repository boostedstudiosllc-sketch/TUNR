# Kerfuffle: product and engineering brief

One message. Every channel. At once. Until they say "Got it".

An original product. The idea of a message that reaches you everywhere at once is
old sitcom fodder; the name, look, copy and code here are our own. Never use names,
logos, characters, quotes or dog/bark gags from any TV show, in the app or marketing.

## The three ideas that make it real
1. **The receiver owns the channels.** Dana makes a page, `/@dana`, and connects her own
   channels. Senders only ever see "Dana", never her number or address. Nobody can be
   kerfuffled who did not sign up and verify that channel. This is the consent model.
2. **"Got it" stops everything.** Any channel's message carries a one-time ack link.
   One tap cancels everything still waiting and tells the sender.
3. **Every message is a growth loop.** Senders are the new people: receivers already have a
   page. So "Get your own page" sits on the sender's live status view, strongest the moment it
   flips to "Got it". The ack page offers "Share your page" instead.
   The sign-up email becomes the first verified channel (the magic link proved it), and new
   pages accept guest senders by default; the receiver can turn that off.

## Loudness (sender picks; receiver sets the maximum they allow)
- `nudge`: first channel only.
- `fuss`: all channels, one after another, 60 s apart, stopping at "Got it".
- `kerfuffle`: all channels at once, then one repeat after 5 min if there is no "Got it".
Quiet hours (receiver's time zone) hold messages until they end.

## Stack
Node 22+, ES modules, `node:http`, `node:sqlite`, `node:test`. Runtime dependencies:
`nodemailer` and `web-push` only. No build step, no framework. Everything in `kerfuffle/`.
Plain HTML/CSS/ES modules in `public/`. Do not touch any file outside `kerfuffle/`.

## Files and owners
- Backend: `package.json`, `server.js`, `src/*.js`, `src/channels/*.js`, `test/*.test.js`, `.env.example`
- Frontend: `public/**` (index.html, app.html, send.html, ack.html, js, css, icons, sw.js, manifest)
- Docs: `docs/**`, `README.md`

## Accounts
Email magic link (no passwords). `HttpOnly; SameSite=Lax; Secure` (in production) cookie.
Without SMTP configured in development, the link is printed to the server log, never returned by the API.
Store only hashes of session, login and ack tokens.

## API (JSON; errors are `{error:{code,message}}`, message in plain words with the cause)
- `POST /api/login {email}` → 202 always (does not reveal whether an account exists)
- `GET /login?token=` serves a confirm page; `POST /api/login/confirm {token}` → sets cookie, `{user}`
- `POST /api/logout`
- `GET /api/me` → `{user:{handle,name,maxLoudness,quietStart,quietEnd,timezone,allowGuests,paused}, channels:[…], available:[channel types configured on this server]}`
- `PATCH /api/me` any of those user fields
- `POST /api/channels {type,target}` → creates unverified, sends a 6-digit code through it
- `POST /api/channels/:id/verify {code}`; `POST /api/channels/:id/test`; `DELETE /api/channels/:id`; `PUT /api/channels/order {ids}`
- `GET /api/push-key` → `{key}` (VAPID public); push channels take the subscription object as target and are verified by the same code
- `GET /api/p/:handle` → public page `{name,handle,maxLoudness,channelTypes,allowGuests}`; no targets
- `POST /api/p/:handle/send {body (1-280), loudness, fromName, statusToken?}` → `{id, statusToken}`. The browser picks `statusToken` (43 URL-safe characters); repeating it returns the first message instead of sending again. Signed-out senders only if allowGuests.
- `GET /api/status/:id?token=` → `{state, deliveries:[{type,state,at,reason}], ackedAt, reply}` for the sender; no targets
- `GET /api/inbox` , `POST /api/inbox/:id/ack {reply?}`, `POST /api/inbox/:id/block`, `GET /api/blocks`, `DELETE /api/blocks/:id`
- `GET /k/:token` serves ack page; `GET /api/k/:token` → `{fromName,body,state,handle}`; `POST /api/k/:token {reply?}` acks. **GET never acks** (link previewers fetch links).
- `GET /healthz`
Routes: `/` landing, `/app` dashboard, `/@handle` send page, `/k/:token` ack page.

## Channels (adapter = `{type, configured(env), validate(target), send(target, msg)}`)
email (SMTP), sms and voice (Twilio REST), push (web-push), slack / discord (incoming webhook URL, host allowlist),
telegram (bot), ntfy (topic on ntfy.sh). An adapter with no config is not offered. Never report a
delivery as sent unless the provider accepted it. A `log` adapter exists for development only.

## Delivery
Deliveries are rows in SQLite with `due_at` and `state` (waiting, sending, sent, failed, cancelled). One worker loop claims due
rows, sends with a timeout, retries twice with backoff, survives restarts, and never double-sends on ack races.

## Limits
Per receiver+sender 5/10 min; per IP; per receiver 60/h overall; login 5/15 min per email; codes 5 tries, 10 min.
Voice and SMS cost money: global daily caps from env.

## Look
A printed fairground/telephone-exchange poster, bold and grown up: hot vermilion, ink, off-white paper, one electric
blue accent. Heavy condensed display type, clean grotesque body. Mark: concentric broken arcs bursting from one dot.
No emoji icons, no gradients, no animals. Dark mode works. WCAG AA, 44 px targets, 360 px phones, reduced motion respected.
Copy: short, dry, confident. Never invent users, testimonials or numbers.
