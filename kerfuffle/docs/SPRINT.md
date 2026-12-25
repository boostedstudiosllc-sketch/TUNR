# Sprint 1: a kerfuffle that works end to end

**Goal:** Dana makes a page and verifies a channel. Sam sends from `/@dana` without an account. It reaches every channel.
One "Got it" stops the rest and Sam sees it. Proven by tests, on a phone, with no critical security finding open.

**Status key.** *To do*: nothing on disk. *Building*: files exist, not tested by anyone else. *Check*: owner says finished, awaiting proof.
*Done*: acceptance test seen passing by someone other than its author. *Blocked*: needs the owner.
**Limit:** two stories building per agent. Finish before starting.

## Board (from the files on disk, 25 Dec 2026, 16:16 UTC)
| # | Story | Owner | Acceptance test | Status |
|---|---|---|---|---|
| 1 | Server, database, config | backend | Fresh copy: `npm ci && npm start` serves `/healthz` 200 with no `.env` | Building (package.json only) |
| 2 | Sign in by email link | backend | A link works once, expires, and 5 tries per 15 min are enforced; only hashes stored | To do |
| 3 | Add, verify, test, remove, reorder channels | backend | Unverified channel never receives a send; code dies after 5 tries or 10 min | To do |
| 4 | Eight channel adapters | backend | Unconfigured ones are not offered; provider refusal shows as failed, never sent | To do |
| 5 | Send at three loudness levels | backend | nudge = 1 channel; fuss = 60 s apart; kerfuffle = all, plus one repeat at 5 min | To do |
| 6 | Quiet hours | backend | Held over midnight and through a clock change, then sent once | To do |
| 7 | "Got it" stops everything | backend | GET never acks; acking mid-send cancels all waiting; double tap is harmless | To do |
| 8 | Worker survives trouble | backend | Killed mid-send and restarted: nothing lost, nothing sent twice | To do |
| 9 | Limits, block, pause, cost caps | backend | Each limit has a failing-then-passing test; SMS and voice stop at the daily cap | To do |
| 10 | Landing page | frontend | 360 px, dark and light, keyboard only; no invented numbers or users | To do |
| 11 | Dashboard | frontend | New user gets from email to verified channel on a phone without help | To do |
| 12 | Send page and live status | frontend | Signed-out send works; each state and failure reason shown in plain words | To do |
| 13 | "Get your own page" on the sender's status view | frontend | Appears when status turns to "Got it"; the ack page offers "Share your page" | To do |
| 14 | Ack page | frontend | One tap, with optional reply; used and expired links explain themselves | To do |
| 15 | Installable app and push | frontend | Install, subscribe, receive, tap through to the ack page | To do |
| 16 | Brand, type, icons | frontend | WCAG AA contrast, 44 px targets, reduced motion respected | Building (fonts, base CSS) |
| 17 | Process map and waste list | process | Steps and seconds from landing to first "Got it", before and after | To do |
| 18 | Security review | security | Written findings, each with a failing test; no critical or high left open | To do (after 1–9) |
| 19 | Simplify and polish | improver | Less code or a better screen, all tests still green | To do (after 18) |
| 20 | Phone screenshots, dark and light | improver | Every screen at 360 px seen by a person, no overflow | To do |
| 21 | README a stranger can follow | **unassigned** | Someone new runs it in 10 minutes from the README alone | To do |
| 22 | Launch plan | sprint | Sources linked, claims labelled, no fake proof | Check |
| 23 | Name, domain, email, hosting, terms | **you** | Section 6 of `LAUNCH.md` ticked off | Blocked on owner |

**Critical path:** 1 → 3 → 5 → 7 → 12 → 18. If time runs short, cut 15, then all adapters except email, push, Telegram and ntfy.

## Definition of done
1. The acceptance test passes and someone other than the author saw it pass. `npm test` is green, none skipped or weakened.
2. Every error says what went wrong in plain words. Senders never see a number, address or provider detail.
3. Screens checked at 360 px in dark and light, by keyboard, with reduced motion.
4. Nothing touched outside `kerfuffle/`. No secrets in the repository. No new runtime dependency.
5. Copy is ours: no TV names, quotes or gags; no invented users, numbers or testimonials.
6. The change is smaller than the last idea for it, or someone can say why not.

## Risks
| Risk | Chance | Harm | What we do |
|---|---|---|---|
| Used to harass someone | High | High | Receiver-owned channels, limits, block, pause; abuse test in story 18 |
| SMS or voice bill runs away | Medium | High | Daily caps, prepaid balance without auto-recharge, launch without them |
| Texts blocked until US registration clears | High | Medium | Launch on free channels; owner applies now |
| Name clashes with an existing mark | Medium | High | Owner checks before buying domains or printing anything |
| A message says "sent" but never lands | Medium | High | "Sent" only when the provider accepts; screen says sent, not seen, until "Got it" |
| Sign-in email lands in spam | Medium | High | Provider with SPF, DKIM and DMARC; tested on three mail services |
| Real providers behave unlike our tests | High | Medium | One real send per channel before launch; not provable here without keys |
| Taken as an emergency service | Medium | High | "Not for emergencies" on the send page and in the terms |

## Next sprints, most valuable first
**Sprint 2: ready for strangers**
1. No-signup demo on the landing page, clearly labelled as a demo. Show HN needs it; it is also the best explanation.
2. One real send through every channel we launch with, on real phones.
3. Daily loop counts (page made, viewed, sent, got it, new page). Without them the growth plan is guesswork.
4. Off switches for voice, SMS and guest sending that need no deploy, plus spend and stuck-delivery alerts.
5. Privacy policy, terms, account deletion and data export.
6. Share kit: link preview image, QR code, printable door card.

**Sprint 3: reasons to stay**
1. Texts and calls live, once registered, with the phone consent record.
2. Trusted senders: people you name may be louder than strangers, or get through quiet hours.
3. Team page: one link kerfuffles whoever is on call; the first "Got it" wins.
4. Private send address for home automation and server alerts.
5. Paid allowance for texts and calls, priced from real cost per user.
