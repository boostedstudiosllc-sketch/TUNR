# Sprint 1: a kerfuffle that works end to end

**Goal:** Dana makes a page and verifies a channel. Sam sends from `/@dana` without an account. It reaches every channel.
One "Got it" stops the rest and Sam sees it. Proven by tests, on a phone, with no critical security finding open.

**Result: the build is finished and works end to end on a test machine. It is not launched, and no real provider or real phone has been tried.**
Checked 25 Dec 2026, 16:52 UTC, by the sprint manager: `npm test` 68 of 68 pass, none skipped. A fresh copy installed and ran. Chromium at 360 px
went from sign-up to "Got it" using the development log channel; opening the link did not count as "Got it", tapping it did, and the repeat was called off.

**Status key.** *Done*: acceptance test seen passing by someone other than its author. *Built*: finished and tested here, but the real-world part is unproven.
*Reported*: the owner says finished; the sprint manager could only check part. *Blocked*: needs the owner.

## Board
| # | Story | Owner | Acceptance test | Status |
|---|---|---|---|---|
| 1 | Server, database, config | backend | Fresh copy: `npm ci && npm start` serves `/healthz` 200 with no `.env` | Done |
| 2 | Sign in by email link | backend | A link works once, expires, is rate limited; only hashes stored | Built; no real mail sent |
| 3 | Add, verify, test, remove, reorder channels | backend | Unverified channel never receives; code dies after 5 tries or 10 min | Done |
| 4 | Eight channel adapters | backend | Unconfigured ones not offered; provider refusal shows as failed, never sent | Built; stand-ins only |
| 5 | Send at three loudness levels | backend | nudge = 1; fuss = 60 s apart; kerfuffle = all, plus one repeat at 5 min | Done |
| 6 | Quiet hours | backend | Held over midnight and through a clock change, then sent once | Done |
| 7 | "Got it" stops everything | backend | GET never acks; acking mid-send stops retries; double tap is harmless | Done |
| 8 | Worker survives trouble | backend | After a crash nothing is lost. Repeating a send request cannot double it | Done; see note |
| 9 | Limits, block, pause, cost caps | backend | Tests cover each limit; SMS and voice stop at the daily cap | Done |
| 10 | Landing page with no-signup demo | frontend | 360 px, dark and light; labelled "Demo"; no invented numbers or users | Done; wording fix below |
| 11 | Dashboard | frontend | Sign-up to verified channel at 360 px | Done |
| 12 | Send page and live status | frontend | Signed-out send works, by keyboard too; states and reasons in plain words | Done |
| 13 | "Get your own page" on the sender's status view | frontend | Prominent when status turns to "Got it"; ack page offers "Share your page" | Done |
| 14 | Ack page | frontend | One tap, optional reply; used and expired links explain themselves | Done |
| 15 | Installable app and push | frontend | Install, subscribe, receive, tap through on a real phone | Built; never on a phone |
| 16 | Brand, type, icons | frontend | AA contrast, 44 px targets, reduced motion respected | Done; screen readers untested |
| 17 | Process map and measures | process | Steps before and after, with queries (`PROCESS.md`) | Done; queries not re-run |
| 18 | Security review | security | Every finding fixed, with tests | Reported: 2 audits, 19 found, all fixed |
| 19 | Simplify and polish | improver | Less code or a better screen, all tests still green | Reported; tests are green |
| 20 | Phone screenshots, dark and light | improver | Main screens seen at 360 px, no overflow | Done, except sideways phones |
| 21 | README a stranger can follow | team | Someone new runs it in 10 minutes from the README alone | Built; no stranger has tried |
| 22 | Launch plan | sprint | Sources linked, claims match the app, no fake proof | Done; items marked [check] |
| 23 | Name, domain, email, hosting, terms | **you** | The list below, ticked off | **Blocked on owner** |

**Note on 8:** if the server dies between sending and hearing back, a message can still go out twice. A rare repeat was chosen over a lost message.
**Never tested:** any real provider, push on a real phone, the demo's sound by ear, Safari, Firefox, any screen reader.

## Before launch: the owner
1. **Decide the name**, after a trademark check. Then buy the domain. 2. Hosting, with HTTPS and a lasting disk. 3. Mail provider and its domain records.
4. **Raise `EMAIL_DAILY_CAP`** (500 by default): sign-in links share it, so a good day could lock new people out.
5. If using texts or calls: US registration, a Twilio spending limit, and the number's webhook set to `/twilio/sms`. Without it, a STOP cannot be undone.
6. Privacy policy and terms (none exist yet). 7. Ask a lawyer whether phone consent records must outlive a deleted account.

## Before launch: us
1. **Fixed: the landing page overclaimed.** It now says "One tap on Got it stops the lot", which is what happens.
2. **Fixed: "Not for emergencies" is on the send page** as well as in the README.
3. One real send and one "Got it" through every channel we launch with, on an iPhone and an Android phone. Then Safari, Firefox and one screen reader.

## Definition of done
The acceptance test was seen passing by someone other than the author; `npm test` is green with nothing skipped or weakened. Errors say what went wrong in
plain words, and senders never see a number or address. Screens work at 360 px, dark and light, by keyboard. No secrets, no new runtime dependency, copy is ours.

## Risks
| Risk | Chance | Harm | What we do |
|---|---|---|---|
| Real providers behave unlike our stand-ins | High | High | The real-send test above, before any post |
| Used to harass someone | High | High | Built: own channels only, limits, block, pause. Watch blocks per 100 messages |
| Email cap or spam folder stops sign-ups | Medium | High | Raise the cap; domain records; test on three mail services |
| Name clashes with an existing mark | Medium | High | Owner checks before spending |
| SMS or voice bill runs away | Low | High | Built: daily caps, per account too. Owner: prepaid, no auto-recharge |
| Taken as an emergency service | Medium | High | Warning on the send page and in the terms |

## Next sprints, most valuable first
**Sprint 2: ready for strangers.** 1. The three "us" items above. 2. Daily counts of page views and sends, so the growth loop can be measured. 3. Off switches that need no
restart, including guest sending, plus spend and stuck-message alerts. 4. Phones held sideways: the demo button is off screen. 5. QR code and printable door card.
6. Telegram form names the bot to message. 7. Small tidy: "answered in 0 seconds" when clocks differ; unused classes in `send.js`; unused options in `login-form.js`.

**Sprint 3: reasons to stay.** 1. Texts and calls live, once registered. 2. Trusted senders who may be louder or get through quiet hours. 3. Team page: one link reaches
whoever is on call, first "Got it" wins. 4. Private send address for home automation and alerts. 5. Paid allowance for texts and calls, priced from real cost.
