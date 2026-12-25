# Launch plan

One message. Every channel. At once. One tap stops it.
Facts checked 25 December 2026. Items marked **[check]** could not be confirmed at the source. Posts were matched
to the finished app the same day. No real provider or real phone has been tried yet, so test every channel you name first. No invented users, numbers or quotes, ever.
**Never write "keeps going until they answer".** A kerfuffle goes out once, repeats once after five minutes, then stops.

## 1. The call: launch on free channels, add SMS and calls later
Push, Telegram, ntfy, Slack and Discord have no per-message fee we have to cap, and email costs little. US texts need carrier registration first:
Twilio quotes [up to 5 business days for a standard campaign review](https://www.twilio.com/docs/messaging/compliance/a2p-10dlc/direct-sole-proprietor-registration-overview), and a rejection means going again.
Apply now, launch without waiting, and make texts a second piece of news. Until then, no post may promise texts or calls.

## 2. The loop
Only people with a page can receive, so the ack page is mostly seen by existing users. The new person is the **sender**:
1. Dana makes a page and connects channels. 2. She shares `/@dana`. 3. Sam opens it and sends without an account (guests are allowed unless Dana turns that off). 4. Sam watches the status turn to "Got it". 5. **That screen** offers Sam his own page (built). Back to 1.

Formulas (count people, not clicks; measure one cycle at a time):
- `V` = different non-users who open a new user's page. `s` = share of them who send.
- `c1` = share of senders who go on to make a page **and verify a channel**. `c2` = the same for viewers who never send.
- `K = V × (s × c1 + (1 − s) × c2)`
- Total users from `N0` starters: `N0 / (1 − K)` when K < 1. Growth feeds itself only when K > 1.
- Doubling time when K > 1: `cycle length × ln 2 / ln K`. Halving the cycle halves the doubling time.

**Illustration only; every input is a guess, not a result:** V 12, s 35%, c1 15%, c2 2% gives K = 12 × 0.0655 = 0.79, so
100 starters become about 470. With the same rates, K = 1 needs V ≈ 15.3; or keep V at 12 and lift c1 to about 20%.
So the order of work is: get pages shared (V), then the "Got it" moment (c1). Slogans come third.

**What we can measure today:** the five queries in `PROCESS.md`, run by hand, including pages made from the sender's status screen per 100 answered guest messages.
Page views are not counted, so `V`, `s` and `c2` stay unknown until Sprint 2 adds a daily count. The rough stand-in: new pages from the status screen ÷ new pages one cycle earlier.
Raise V honestly: the "Copy link" button (built), a QR code and printable door card (Sprint 2), and a bio line ("Urgent? Kerfuffle me"). Never import contacts and never message anyone on a user's behalf.

## 3. Thirty-second demo (vertical 1080 × 1920; also cut 16:9)
Real app, real deliveries, own test accounts. Show only our screens, no third-party logos. Push has never been tried on a real phone, so rehearse first. The landing page demo is a simulation: film it only with its "Demo" label showing. If you speed anything up, say so on screen.

| Time | Shot | On-screen text |
|---|---|---|
| 0:00–0:03 | A phone face down on a desk, silent | "You've messaged them. Twice." |
| 0:03–0:07 | `/@dana` on another phone; type "Your car is being towed" | "One message." |
| 0:07–0:10 | Thumb moves nudge → fuss → kerfuffle, presses send | "Pick how loud." |
| 0:10–0:16 | Phone, laptop and tablet light up together. Hold the shot, live sound | "Every channel. At once." |
| 0:16–0:20 | Sender's live status: channels going to sent, one by one | none |
| 0:20–0:24 | Dana taps "Got it"; everything still waiting is cancelled; silence | "One tap stops it all." |
| 0:24–0:27 | Dana's settings: maximum loudness, quiet hours | "You decide who can reach you, and how loudly." |
| 0:27–0:30 | The mark, the web address | "Kerfuffle. Get your own page." |

The joke is the contrast between racket and silence, so use no music under 0:10–0:24. Add captions. The hook must work with sound off.

## 4. Posts
Swap `[LINK]` and `[VIDEO]`. Post each once, from your own established account.
### Show HN: write this one yourself
HN says ["Please don't put generated text in HN posts"](https://news.ycombinator.com/newsguidelines.html), so there is deliberately no paste-ready text. [Show HN](https://news.ycombinator.com/showhn.html) also wants something people can try, ideally without signing up, that you worked on personally, that is not a quickly generated one-off, and no asking friends to vote or comment.
**The landing page has a no-signup demo, but it is a simulation; say so.** Real use needs an email address. Do not post until you can answer questions about the code.
Facts to write from, in your own words:
- Suggested shape for the title: `Show HN: Kerfuffle – [what it does, plainly, no adjectives]`
- The receiver owns the channels; senders never see a number or address. Why that is the consent model.
- GET never acknowledges, because link previewers fetch links. The ack race, and why a crash can cause a rare duplicate: we chose a repeat over a lost message.
- Node, SQLite, two runtime dependencies, no build step. Say how AI was used; you will be asked.
- What is weak: name it before they do. The README's "Honest limitations" is a good start. End with the thing you actually want advice on.
### Product Hunt
[60-character tagline, 500-character description, one image minimum at 1270 × 760 (three advised), up to 3 tags](https://help.producthunt.com/en/articles/17834537-4-build-your-product-page).
["Never ask for upvotes"](https://help.producthunt.com/en/articles/17734384-5-how-to-promote-your-launch-and-what-to-avoid): it can get you removed. Asking for feedback is fine.
> **Tagline:** One message, every channel. One tap stops the lot.
> **Description:** Make a page, connect your channels, share one link. People who need you type one message and pick how loud: a nudge, a fuss, or a full kerfuffle on everything at once. Tap "Got it" once and it all stops, and the sender sees that you saw it. Senders never see your number or address. You set the maximum loudness and your quiet hours.
> **First comment:** Hello, I made Kerfuffle. Important messages lose to group chats, so this one goes everywhere at once. The receiver is in charge: only channels you connected, only as loud as you allow, and one tap stops it. Two questions. Which channel is missing? And would you put this link in your bio, or only give it to family? It is not an emergency service.
### Reddit
Rules differ by community and Reddit blocked our check, so read the sidebar first **[check]**. Use an account with a real history.
- **r/SideProject**: the natural first stop. Reported as welcoming launches **[check]**.
- **r/selfhosted**: only if the code is public and self-hosting is documented. Its bot reportedly [asks how AI was used and checks whether the repo is under three months old](https://winbuzzer.com/2026/10/27/reddits-open-source-forum-bans-ai-assisted-projects-xcxwbn/); new projects may belong in a megathread **[check]**.
- **r/opensource**: skip. It [excludes AI-assisted projects and anything without a year of maintenance](https://winbuzzer.com/2026/10/27/reddits-open-source-forum-bans-ai-assisted-projects-xcxwbn/).
> **Title:** I made a page that messages me on everything at once, and one tap stops it
> **Body:** You connect your own channels, then share one link. Whoever needs you types a message and picks how loud. "Kerfuffle" hits every channel at the same time. If you don't answer, it tries once more five minutes later. One tap on "Got it" stops the lot, and their screen shows you saw it. They never see your number, and you set quiet hours and a maximum loudness. I made it, and it was built with AI help. [LINK] I'd like to know where it breaks, and whether "loudness" makes sense without an explanation.
### TikTok and Reels
Turn on TikTok's [commercial content disclosure and choose "Your brand"](https://ads.tiktok.com/resources/help/article/about-the-commercial-content-disclosure-setting-for-advertisers). Record live sound rather than borrowing a track.
> One message. Every channel. At once. Then one tap, and silence. Make your own page: link in bio. #sideproject #productivity #apps

Follow-ups, one idea each: quiet hours holding a message; "nudge, fuss, kerfuffle" side by side; the reply that appears on the sender's screen.
### LinkedIn
[No repetitive promotion, and no agreeing to like each other's posts](https://www.linkedin.com/legal/professional-community-policies).
> "Did you see my message?" is a second message about the first message.
> I built Kerfuffle to retire it. You make a page and connect your channels. People who need you send one message, and it goes everywhere at once. Tap "Got it" and it stops, and they can see you have read it.
> The design rule: the receiver is in charge. You choose the channels, the maximum loudness and the quiet hours. Nobody sees your number.
> [VIDEO] [LINK] For anyone on call, on site or on the school run: what would you need before you gave this link to your team?
### X
> 1/ One message. Every channel. At once. One tap stops it. This is Kerfuffle. [VIDEO]
> 2/ You connect your own channels and share one link. Senders never see your number. You set how loud they can get.
> 3/ "Got it" stops everything still waiting, and shows them you saw it. Get your own page: [LINK]

Post it once. No bulk replies, no uninvited mentions, no automated posting. X blocked our rules check **[check]**.

## 5. Launch day (Pacific Time)
Product Hunt launches [go live at midnight and run all day](https://help.producthunt.com/en/articles/17834537-4-build-your-product-page). Give Show HN its own day at least a week later: you can only answer one crowd properly. Pick a Tuesday to Thursday (our preference, not a proven rule).

| Time | Do |
|---|---|
| Day before, 16:00 | Freeze code. Back up, and restore the backup once. Check caps and alerts. Practise turning a channel off. Sleep. |
| 00:01 | Product Hunt is live. Check the link, post the first comment. Full send test on a phone that isn't yours. |
| 06:00 | Check errors, failed deliveries and spend. Answer every comment. |
| 07:00 | X thread, then LinkedIn. Reply yourself. |
| 09:00 | TikTok and Reels. Tell the friends who tested it: "It's live, tell me what breaks." Never "vote". |
| 10:00 | r/SideProject, if its rules allow. Stay an hour. |
| 12:00 | Run the five queries in `PROCESS.md`. Fix the worst drop-off only if it is a text change. Otherwise write it down. |
| 15:00 | Post one real thing learned today. Check spend and blocks per 100 messages. |
| 18:00 | Second round of replies. Ship no features. |
| 21:00 | Backup, error check, note tomorrow's top three. Stop. |

## 6. What the owner must do first, slowest first
1. **Name check.** A UK property marketplace trades as [Kerfuffle](https://tracxn.com/d/companies/kerfuffle/__I6AkYs4PbIasT49k1JADMvcRxi9LjwIzP7Llr2mg88Q), and KERFUFFLE! appears to be a registered US mark for toys and games (serial 98402409) **[check]**. We found no live software mark, but that was a web search, not clearance. Search [USPTO](https://tmsearch.uspto.gov/) and [UK IPO](https://www.gov.uk/search-for-trademark), classes 9, 38 and 42, and ask a trademark lawyer before spending on the name.
2. **Twilio and US A2P 10DLC.** [Anyone texting the US from a normal local number through an app must register, hobbyists included](https://www.twilio.com/docs/messaging/compliance/a2p-10dlc). In the US or Canada with no tax ID you register as a sole proprietor: one campaign, one number, about 3,000 segments a day across US carriers (1,000 to T-Mobile). With a tax ID you must use a Standard or Low-Volume brand. A reseller lists [$22.50 once plus $1.50 to $10 a month](https://help.gohighlevel.com/support/solutions/articles/155000005200); confirm in the Twilio Console **[check]**. One sole-proprietor number would handle roughly 1,000 three-segment texts a day, which a good launch day could pass. Toll-free numbers avoid 10DLC but [need their own approval first](https://www.twilio.com/docs/messaging/compliance/toll-free/console-onboarding).
3. **Consent wording.** Twilio requires [consent from each recipient, a named sender on every message and an opt-out in the first](https://www.twilio.com/en-us/legal/messaging-policy). Built: the phone screen asks for a tick against that wording and keeps a dated record, but the record goes when the account is deleted. **Ask a lawyer whether it must be kept longer.** Automated voice calls to US mobiles need [prior consent, and must say who is calling and give a number](https://www.law.cornell.edu/cfr/text/47/64.1200). US opt-out rules [were rewritten this autumn](https://www.manatt.com/insights/newsletters/client-alert/fcc-replaces-revoke-all-rule-and-permits-callers-to-designate-an-exclusive-revocation-method); STOP is honoured at once for texts and calls, **but only if you point the number's incoming-message webhook at `/twilio/sms`** (see README).
4. **Privacy policy and terms.** Neither exists yet. Have them live before the campaign application, reviewed by a lawyer. Cover: what is stored and for how long (messages: 30 days), which providers see messages, deletion, minimum age, no marketing or harassment, and **not for emergencies: delivery is not guaranteed**. That warning is on the send page and in the README.
5. **Domain.** kerfuffle.com and kerfuffle.app are taken. getkerfuffle.com showed no registration record today; confirm at a registrar, after step 1. Short matters: the link goes in every text.
6. **Email.** Use a mail provider and add its SPF, DKIM and DMARC records. Gmail asks [all senders for SPF or DKIM; above 5,000 a day, both plus DMARC; and spam reports under 0.3%](https://support.google.com/a/answer/81126). Test to Gmail, Outlook and Yahoo. **Raise `EMAIL_DAILY_CAP` before launch day:** it defaults to 500 in 24 hours for the whole server, sign-in links share it, and messages may use at most 80%. Set it just under your provider's own limit.
7. **Hosting.** One always-on Node 22+ server with HTTPS and a disk that survives restarts (SQLite lives there). Not serverless, not two copies. Set `TRUST_PROXY` correctly or limits misfire. Nightly backup kept elsewhere (the README has the command), plus an uptime check on `/healthz`.
8. **VAPID keys.** `npx web-push generate-vapid-keys` once. Keep the private key secret and never change it casually: existing push subscriptions stop working.

## 7. Cost guardrails
US prices today: SMS [$0.0083 a segment plus about $0.0035 to $0.005 carrier fee](https://www.twilio.com/en-us/sms/pricing/us); calls [$0.014 a minute](https://www.twilio.com/en-us/voice/pricing/us).
- **Planning figure per kerfuffle** (3-segment text, 1-minute call, one repeat): `2 × (3 × $0.0133 + $0.014)` ≈ **$0.11**. A single character outside the basic SMS set, can double the text cost. The app strips emoji and curly quotes; other alphabets still cost more.
- **Daily ceiling** = `SMS cap × segments × $0.0133 + call cap × minutes × $0.014`. The app's default caps (100 texts, 50 calls) come to about **$4.70 a day** on that basis; long calls cost more.
- Prepaid Twilio balance with auto-recharge **off**. That is the real hard stop; our caps are the first one.
- Allow only the countries you serve: `PHONE_PREFIXES` in the app (US and Canada by default), and Twilio's own [SMS](https://www.twilio.com/docs/messaging/guides/sms-geo-permissions.md) and voice permissions. Turn on [SMS pumping protection and usage alerts](https://www.twilio.com/docs/usage/anti-fraud-developer-guide): fake sign-ups requesting codes are a common attack.
- Codes, retries and tests all count towards the caps. One account gets at most 20 texts and calls a day, and guests cannot trigger either unless the page's owner allows it. Free channels carry on when a cap is reached.

## 8. If it takes off
1. **Protect first.** Turn off voice, then SMS: remove `VOICE_CONTACT_NUMBER`, then the `TWILIO_` settings, and restart. There is no server-wide switch for guest sending yet (Sprint 2). Never turn off "Got it", block or delete.
2. **Say so.** One honest line on the landing page (a text edit): "Texts are paused today. Everything else is working."
3. **Watch four things:** oldest waiting delivery, failure rate by channel, abuse reports, spend. A late kerfuffle is a broken kerfuffle.
4. **Scale the simple way:** a bigger single server first. Move off SQLite only when measured write waits delay deliveries.
5. **Raise limits:** apply for a higher Twilio brand tier early. Raise email volume gradually and watch the spam rate.
6. **Pay for it:** free channels stay free; charge for texts and calls above a small allowance. Set the price from real cost per user.
7. **Abuse outranks growth.** Someone will try to use this to pester. Same-day answers, visible block button, no exceptions for big accounts.

**If it doesn't take off:** if the measured K stays under 0.3 after two cycles, stop posting. Interview ten people who made a page and never shared it.
