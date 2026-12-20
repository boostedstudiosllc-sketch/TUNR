# Bug inventory

Every bug TUNR is known to have fixed, where the fix lives, and the test that
keeps that whole class of bug from coming back. Sources: commit messages
(history is squashed before 30 Nov 2026, so older fixes come from migration
notes), migrations that describe fixes, tests that pin a past bug (the "BUG:"
cases in `test/fitCheckHard.test.js`), and comments in `src/lib`, `api`.

**Property tests** state a rule for *any* input, not one example:
- Unit (fast-check, fixed seed): `test/properties/*.property.test.js`, run by
  `npm test`. Explore further with `FC_SEED=7 FC_RUNS=20000 node --test test/properties/<file>`.
- Database (random inputs, `setseed` for repeatability):
  `supabase/tests/properties_*.test.sql` and `host_lookalikes.test.sql`, run by
  `npm run test:db:local`.

Short names below: **links** = `links.property.test.js`, **time** =
`time.property.test.js`, **features**, **carSpotter**, **errors**, **money**,
**rush**, **fitment**, **recovery**, **static** (all in `test/properties/`);
**sql:codes** = `properties_codes_links.test.sql`, **sql:limits** =
`properties_limits.test.sql`, **sql:membership** = `properties_membership.test.sql`,
**sql:lookalikes** = `host_lookalikes.test.sql`.
"Example test" means an existing test pins the bug with fixed cases only.

## Links, pages and outside addresses

| # | What broke | Fix | Covered by |
|---|---|---|---|
| 1 | A meet's "via Instagram" link or a perk link could be `javascript:` and take over a viewer's account | `176_safe_links.sql` (web_link_ok), `src/lib/safeUrl.js` | links: webLink (any string; idempotent; any non-web scheme) · sql:codes: web_link_ok over 3,000 random strings |
| 2 | **Found by property test:** a photographer's page link kept a quote in the host (`"evil.example` → `https://"evil.example/`), skipping the webLink rule | `src/lib/photographer.js` | links: photoPageLink |
| 3 | A forged X-Forwarded-Host made the server fetch (and cache) another site's page as TUNR's | `api/_lib/origin.js`, `api/_lib/seo.js` requestOrigin | links: pageSource, requestOrigin, loadIndexHtml |
| 4 | `$'`, `` $` ``, `$&` in a meet title copied parts of the page into itself | `api/_lib/seo.js` injectPage | links: injectPage, escapeHtml |
| 5 | Cron routes: secret compared in non-constant time; open address could be hammered | `api/_lib/cron.js` | links: sameSecret, cronGate |
| 6 | Admins' claim list showed a meet's source link as typed (could be `javascript:`) | `154_claim_fixes.sql` #5 | Example test (`meet_claim_fixes.test.sql`); the link rule itself is the web_link_ok property |
| 7 | Found-meets batch files could carry non-https flyer/source links | `scripts/check-found-meets.mjs` | links: found-meets batch file |

## Pictures that must be stored on TUNR (tracking pixels)

| # | What broke | Fix | Covered by |
|---|---|---|---|
| 8 | A meet's picture or flyer could be any website (logs viewers' IPs) | `175_event_photo_check.sql` | sql:codes: event_photo_ok over 2,000 random addresses |
| 9 | A car's cover photo could be any website | `172_car_cover_photo_check.sql` | links: prefillPhoto (same rule on the phone) · example test `car_spotter.test.sql` |
| 10 | The car scanner's garage hand-off took any link | `src/lib/carSpotterRules.js` prefillPhoto | links: prefillPhoto / garagePrefill |
| 11 | Listing photos: any site whose path looked like ours | `104_policy_fixes.sql` #1 | Example test (`marketplace.test.sql`); same shape as #8 |
| 12 | event-photos uploads into someone else's folder | `104_policy_fixes.sql` #2 | Example test; a storage policy needs real objects, not random strings |
| 13 | Meet photos in the gallery/recap could be any link | `151_social_fixes.sql` | Example test (`meet_recaps.test.sql`) |

## Days and times (Atlanta's day, the venue's clock)

| # | What broke | Fix | Covered by |
|---|---|---|---|
| 14 | Meet times read in the viewer's timezone instead of the venue's | `src/lib/dates.js` | time: round trip, display, on-now/past; whole file re-run under 5 other process timezones |
| 15 | The flyer prompt dated the post by UTC ("01:30 UTC on the 13th is still the 12th in Atlanta") | `api/_lib/flyer.js` buildUserText | time: Atlanta's day agrees in every module |
| 16 | **Found by property test:** a flyer read late on New Year's Eve (Atlanta) got next year's date, since UTC was already in January | `api/_lib/flyer.js` normalizeFlyer | time: flyers year |
| 17 | **Found by property test:** after about 7-8 PM Eastern, tonight's meet lost its weather forecast (range counted from UTC's day) | `src/lib/weather.js` inForecastRange | time: meet weather |
| 18 | **Found by property test:** an Instagram meet running past midnight on the night clocks go back ended an hour early (end = start day + 24 h) | `api/_lib/instagram.js` eventRow | time: Instagram meets |
| 19 | Last Light practice could hand out today's or tomorrow's question (answers in advance) | `api/_routes/last-light.js` | time: Last Light practice / check / reveal |
| 20 | Last Light junk requests weren't refused as bad_request | `api/_routes/last-light.js` | time: Last Light junk |
| 21 | Guess the Car practice could hand out today's car | `104_policy_fixes.sql` #3 | Example test (`rewards.test.sql`) |
| 22 | Ratings test failed in the first hour after midnight Eastern (test used today, not the meet's start day) | `ratings_and_lot_alerts.test.sql` | Test bug, fixed in the test; the rule (Atlanta day) is time: Atlanta's day |
| 23 | Weekly digest test depended on sample meets' dates | `weekly_digest.test.sql` | Test bug, fixed in the test; no logic to property-test |
| 24 | The linkup wheel's 12 AM / 12 PM | `src/lib/linkupTime.js` | time: linkup wheel (example in `linkups.test.js`) |
| 25 | Ticket times shown in Eastern for a meet elsewhere | `152_ticket_and_recap_polish.sql`, ticket screens | Partly: the venue-timezone rule is time; the screen itself can't run in node |

## Feature switches and the dashboard intro

| # | What broke | Fix | Covered by |
|---|---|---|---|
| 26 | Rollout stages had to only ever add people, the same people each time | `src/lib/featureRules.js` | features: stages monotone, stable bucket, ~share reached |
| 27 | The intro played while switched off, before the switches loaded | `src/lib/dashIntro.js` introPlan | features: dashboard intro |
| 28 | The intro played once per phone, or on every screen change | `src/lib/dashIntro.js` introSeen | features: intro storage |
| 29 | Save-failure wording for switches | `src/lib/featureRules.js` saveFailMessage | features: failed save |
| 30 | **Found by property test:** a saved switch called `constructor` (allowed by 166's id check) became a junk flag, since `id in flags` sees inherited names | `src/lib/featureRules.js` flagsFrom / stagesFrom | features: any saved rows |
| 31 | Every feature switch key must be one the database accepts | `166_feature_flags.sql` | static: feature keys |
| 32 | Convoy buttons showed (and made a convoy on the server) while convoy was off; other screens ignoring switches | `2049d3e` screens | Can't: screen behaviour; the switch logic itself is features |
| 33 | Admin reports: stories, notes and messages showed as "undefined" | `src/components/CommunityReports.jsx` | static: every report type the database allows has a label |
| 34 | Help mentioned hidden scratch cards and Last Light points | `24f9c1f` | Example text test (`help.test.js`); wording, not logic |
| 35 | Intro/welcome named a state | `791843c` | Example text test; wording |
| 36 | The intro could be skipped | `6a5221d` | Can't: screen (example test in `dashIntro.test.js`) |
| 37 | Money screens preselected or pushed paid options | `e9e9922` | Can't: screen layout |

## Car spotter and plate blur

| # | What broke | Fix | Covered by |
|---|---|---|---|
| 38 | Plate and VIN text could reach the screen | `api/_lib/carSpotter.js` normalizeCarId | carSpotter: no plate word or VIN-shaped code in any field |
| 39 | **Found by property test:** an 18-character code cut to the 17-character limit became VIN-shaped | `api/_lib/carSpotter.js` text() | carSpotter: same |
| 40 | "tag"/"tags" (Georgia for plate) missing from the plate words | `api/_lib/carSpotter.js` | carSpotter: same (the rule's word list includes tags) |
| 41 | Photos trusted by label, not bytes; no size or pixel limit; 3 photos didn't fit one request | `api/_routes/identify-car.js` | carSpotter: photo bytes, photo upload, three photos fit |
| 42 | The make picked for the garage wasn't on the garage's list | `src/lib/carSpotterRules.js` matchMake | carSpotter: garage prefill |
| 43 | Plate boxes off the photo, backwards, or huge | `normalizePlates`, `src/lib/plateBlur.js` | carSpotter: plate boxes, plate blur, tap to blur |
| 44 | **Found by property test:** the blur area could stop up to a pixel short of the plate box's right/bottom edge | `src/lib/plateBlur.js` plateRect | carSpotter: plate blur |
| 45 | A failed or no-car scan was kept, so SAVE offered a frame with unlocated plates; save didn't wait for the latest blur | `afa4183` CarSpotter screen | Can't: screen state |
| 46 | A database outage crashed the spotter route | `api/_routes/identify-car.js` | Example test (`carSpotter.test.js`) |

## Errors members see

| # | What broke | Fix | Covered by |
|---|---|---|---|
| 47 | Recovery errors showed server setting names; "API 422" counted as plain words | `src/lib/errors.js`, `src/lib/backupEmailRules.js` | errors: errorReason, backup email |
| 48 | **Found by property test:** errorReason passed a hand-built "Couldn't … (raw reason)" straight through, technical words and all | `src/lib/errors.js` | errors: errorReason |
| 49 | **Found by property test:** a code like `status_502` came out as "status 502" from errorReason | `src/lib/errors.js` | errors: errorReason, backup email |
| 50 | **Found by property test:** cutting a long reason at 140 characters could create a database word ("tables" → "table") | `src/lib/errors.js` | errors: errorReason |
| 51 | Errors swallowed by bare `catch {}` | `src/lib/toast.js` convention | Example/static test (`toast.test.js` scans every file) |
| 52 | Screens' code → words tables falling back to "undefined" | `*Rules.js` error tables | errors: every screen's code → words |

## Claims, host names and verification

| # | What broke | Fix | Covered by |
|---|---|---|---|
| 53 | A verified host's name (anyone can take it as a username) claimed meets instantly | `154_claim_fixes.sql` #1 | Example test (`meet_claim_fixes.test.sql`) |
| 54 | A blank host ("", "@") matched every verified host | `154_claim_fixes.sql` #2, `src/lib/claimRules.js` | errors: handles (blank → nothing) · sql:codes: host handles |
| 55 | "@Some.Crew " didn't match "some.crew" | `154_claim_fixes.sql` #3 (meet_host_key), cleanHandle | errors: handles · sql:codes: 1,000 ways of writing a handle |
| 56 | Private, cancelled, past and ticketed meets could be claimed | `154_claim_fixes.sql` #4 | Example test; errors: claim sheet never offers a closed claim |
| 57 | Host reservation was case-sensitive ("TORQ", "torq ") | `012_verification_hardening.sql` #2 | sql:lookalikes |
| 58 | **Found by property test:** the reservation was beaten by a tab, non-breaking or ideographic space, line break or zero-width character, all reading as the same name | `180_host_lookalikes.sql` (new) | sql:lookalikes: 300 random look-alikes |
| 59 | The verification code could be chosen by the client | `012_verification_hardening.sql` #1 | Example test (`core.test.sql`) |
| 60 | An RSVP could be moved onto a private meet by UPDATE | `012_verification_hardening.sql` #3 | sql:limits: 60 random moves |

## Messages and social

| # | What broke | Fix | Covered by |
|---|---|---|---|
| 61 | Unsending made room for more request messages | `162_social_fixes.sql` | sql:limits: random sends and unsends (3 ever) |
| 62 | Unsending reset the 20-a-minute limit | `162_social_fixes.sql` | sql:limits: random sends and unsends (20 a minute) |
| 63 | Unsending wiped a reported message | `162_social_fixes.sql` | Example test (`social_fixes.test.sql`) |
| 64 | Blocks were announced to the blocked person | `162_social_fixes.sql` | Example test |
| 65 | Stories leaked private meets' names | `162_social_fixes.sql` | Example test |
| 66 | Notes/stories could be reported (and read from the queue) by people who can't see them | `162_social_fixes.sql` | Example test |
| 67 | Recaps revealed who checked in (photo links carry account ids) | `151_social_fixes.sql` | Example test (`meet_recaps.test.sql`) |
| 68 | Host ratings borrowed or bombed through a shared host name; voided check-ins kept their ratings | `151_social_fixes.sql` | Example test (`ratings_and_lot_alerts.test.sql`) |
| 69 | Lot alerts from taken-down meets, unconfirmed co-hosts, to blocked people | `151_social_fixes.sql` | Example test |

## Money: shop, tickets, TUNR+, Stripe

| # | What broke | Fix | Covered by |
|---|---|---|---|
| 70 | The same shop item on several cart lines beat the stock check and the 5-of-a-thing limit | `126_shop_fixes.sql` | sql:limits: 150 random carts |
| 71 | A payment for an order an admin cancelled vanished | `126_shop_fixes.sql` | Example test (`shop.test.sql`) |
| 72 | Shop checkout not card-only / no expiry | `api/_lib/stripe.js` | money: checkouts |
| 73 | A meet with ticket sales could be deleted (no refunds) | `146_ticket_fixes.sql` | Example test (`ticket_fixes.test.sql`) |
| 74 | A payment after a cancellation failed and Stripe retried for days | `146_ticket_fixes.sql` | Example test |
| 75 | Seats resold after a hold ran out were oversold when the late payment landed | `146_ticket_fixes.sql` | Example test; sql:limits covers seats never exceeding capacity (holds can't expire inside one test transaction: `now()` is fixed) |
| 76 | The last seats could be sold twice | `145`/`146` start_ticket_order | sql:limits: 80 random tries |
| 77 | Non-US-dollar payments counted as paid | `146_ticket_fixes.sql`, webhook | money: webhook passes the currency · example test for the database refusing it |
| 78 | A co-host or new owner could refund money paid to someone else; refund job treated paid orders as free; failures blocked the queue | `146_ticket_fixes.sql` | Example test |
| 79 | Blocked people could buy from each other | `146_ticket_fixes.sql` | Example test |
| 80 | Events from hosts' own Stripe accounts could pay for TUNR orders | `api/_routes/stripe-webhook.js` | money: host-account events |
| 81 | Ticket checkout allowed slow bank payments | `api/_lib/stripe.js` | money: checkouts |
| 82 | Refunds not idempotent (double tap = two refunds) | `api/_lib/stripe.js` createRefund | money: refunds |
| 83 | A garbled Stripe signature crashed the webhook | `api/_lib/stripe.js` verifyStripeSignature | money: signatures, forged webhook |
| 84 | A failed renewal (past_due) gave the unpaid month free | `123_membership_fixes.sql` | sql:membership |
| 85 | A late "incomplete" switched a payer off | `123_membership_fixes.sql` | sql:membership |
| 86 | An old card subscription ending removed a free membership | `123_membership_fixes.sql` | sql:membership (see open finding 3) |
| 87 | A cancelled old subscription ended a newer one | `123_membership_fixes.sql`, `144_local_shops_fixes.sql` | sql:membership |
| 88 | The admin log didn't say whose membership changed | `123_membership_fixes.sql` | Example test (`membership.test.sql`) |
| 89 | Local shops: logo address gave away the owner; changed links skipped review; a second subscription; alert floods; unconfirmed accounts in stats | `144_local_shops_fixes.sql` | Example test (`local_shops.test.sql`) |
| 90 | Boost Day: pop-up meets, faked RSVP times, half a pin, private meets, hidden meets paying | `133_boost_fixes.sql` | Example test (`meet_boost.test.sql`) |

## Codes, limits and abuse

| # | What broke | Fix | Covered by |
|---|---|---|---|
| 91 | Secret codes came from Postgres random() (not a secure source) | `178_abuse_limits.sql` random_code | sql:codes: 2,000 codes (length, alphabet, no repeats), 200 random alphabets, no letter likelier, bad requests refused |
| 92 | Convoy codes could be guessed without limit | `178_abuse_limits.sql` #1 | Example test (`abuse_limits.test.sql`) |
| 93 | Analytics took any user_id, name, size and number | `178_abuse_limits.sql` #3 | sql:codes: 150 random names, all pinned on the caller |
| 94 | Reports had no ceiling | `178_abuse_limits.sql` #4 | Example test |
| 95 | Storage buckets took any file type and size | `178_abuse_limits.sql` #5 | Example test |
| 96 | Backup email limits beaten by parallel requests | `164_backup_email_fixes.sql` #1 | Can't: needs two database sessions racing; the tests run in one transaction |
| 97 | "Already on another account" answered without counting (address probing) | `164` #2 | Example test (`backup_email.test.sql`) |
| 98 | Many accounts could send codes to one inbox | `164` #3 | Example test |
| 99 | Addresses like `x<a@evil.com>` were stored but mailed elsewhere | `164` #4 backup_email_shape_ok | sql:codes: 3,000 random addresses |
| 100 | No daily email budget (Gmail quota shared with sign-up) | `164` #5 | Example test |
| 101 | Recovery answered differently (or faster) when the address matched | `api/_routes/recover.js` | recovery |

## Database plumbing

| # | What broke | Fix | Covered by |
|---|---|---|---|
| 102 | Member ranking failed live: bare DELETE refused by Supabase's safeupdate | `169_standing_safeupdate.sql` | Static test over every function (`sqlSafeUpdate.test.js`); safeupdate isn't in the local Postgres |
| 103 | schema_migrations writable through the API | `177_sql_access.sql` #1 | Example test (`sql_access.test.sql`) |
| 104 | Block/role helpers callable by anyone | `177_sql_access.sql` #2 | Example test |
| 105 | Tables without RLS / definers without search_path | `177_sql_access.sql` guard | Already a for-all check over every table and function (`sql_access.test.sql`) |
| 106 | Sign-up failed: leftover auth.users trigger | `002_fix_auth_trigger.sql` | Can't: a one-off leftover in the live project |
| 107 | Starter meets carried made-up going counts | `079_zero_seeded_counts.sql` | Can't: a data fix |
| 108 | Hidden (taken-down) meets were fully visible | `018_moderation_queue.sql` | Example test (`core.test.sql`) |
| 109 | A creator could un-hide a meet moderation took down | `029` #3 | Example test |
| 110 | Terms acceptance columns written by the client with the phone's time | `025_terms_acceptances.sql` | Example test |
| 111 | Voiding a check-in left its points claimable; old ledger rows stamped with the migration time | `084_claim_points_fixes.sql` | Example test (`points.test.sql`); the timestamps were a data fix |
| 112 | Last Light paid points (answers are public); a right answer with no tier slipped through | `159_last_light_no_points.sql` | Example + static test (`lastLight.test.js`) |
| 113 | A ticket for another meet was let in at the gate | `152_ticket_and_recap_polish.sql` | Example test |
| 114 | Scratch cards: the server still took plays while switched off | `160_scratch_cards_off.sql` | Example test |
| 115 | The digest's per-member queries were close to the 8 s limit | `151_social_fixes.sql` | Can't: performance |

## Games

| # | What broke | Fix | Covered by |
|---|---|---|---|
| 116 | TUNR Rush froze when a pickup appeared; the catch-up then moved the car up to 0.25 s | `src/lib/rush3d.js`, `TunrRush.jsx` | Static test (`rush.test.js`); the freeze is frame timing in a browser. The promise "replays unchanged" is rush: replay |
| 117 | Lane shuffles differed between browsers, so replays didn't match | `src/lib/rushEngine.js` spawnRow | rush: any run replays exactly |
| 118 | A ⏱ grabbed on the last step still timed the run out | `src/lib/rushEngine.js` step | rush: ⏱ on the last moment |
| 119 | Phones finished runs themselves (scores trusted) | `066_rush_daily_courses.sql`, `api/_routes/rush-finish.js` | rush: replay + move check |

## Fit check

| # | What broke | Fix | Covered by |
|---|---|---|---|
| 120 | ~60 wordings gave a wrong "fits" or "no" (en dash / non-breaking hyphen in "non-adaptive", case and spacing, "w/o", "not for", "Auto-dimming" and "Manual seats" read as a gearbox, "four-wheel steering" as AWD) | `src/lib/fitment.js` | fitment: retyping never changes a reading or verdict; look-alike features; unknown never "fits"; out-of-range year always "no"; best of the garage. The exact wordings stay in `fitCheckHard.test.js` |

## Screen-only fixes (no logic to test in node)

| # | What broke | Fix | Covered by |
|---|---|---|---|
| 121 | Phone-check fixes: layout, tap targets, light-mode contrast, sheets, story viewer, Found-meets zoom (2f95515, 1518e64, 4721e3d, e8f8ff3, 85638a4, 8d4be71, 5268d1a) | `src/components` | Can't: visual; contrast is a for-all static test (`contrast.test.js`) |

## Open findings (not fixed: need the owner's decision)

1. **`status_NNN` shown as "status 502".** When a route answers without an
   error code (e.g. Vercel's own 504 page), the phone makes up `status_502`
   and `ticketError`, `shopError`, `lightError` and `spotError` show
   "Couldn't … (status 502)". CLAUDE.md allows showing a code itself, but
   `errors.js` counts "status NNN" as developer text. Proposed: map
   `status_5xx` to "TUNR's server is having trouble" (and `status_413` to "too
   big") in those four tables. Changes what members see, so left as is; the
   property test accepts the code itself for `status_NNN` only.
2. **Any Supabase project's bucket passes the picture checks.** event_photo_ok,
   listing, car and meet-photo checks (104, 111, 151, 172, 175) accept
   `https://<any 20 letters>.supabase.co/storage/v1/object/public/<bucket>/…`,
   so a host could use their own Supabase project's bucket for a tracking
   picture. Proposed: store this project's ref in a settings row and compare
   it. A design change, so not done.
3. **A free membership is lost when the member cancels their old card plan.**
   Sequence (reproduced locally): paid `active` → admin gives a free membership
   (`via = 'admin'`) → member cancels in Stripe's billing page, Stripe sends
   `customer.subscription.updated` with status `active` → sync_membership sets
   `via = 'stripe'` → at period end `customer.subscription.deleted` → membership
   ends. 123's "free membership kept" only holds if `deleted` comes first.
   Proposed: in sync_membership, while `via = 'admin'`, record the Stripe ids
   and `synced_at` but keep `via`, `active_until` and `is_member`; then extend
   `properties_membership.test.sql` with "once comped, no Stripe sequence ends
   it". Money, so not done.
4. **Claim matching ignores only ordinary spaces.** meet_host_key trims ASCII
   spaces, so a meet listed as `"locals_crew\u00a0"` isn't matched to the
   verified Instagram for an instant claim (it goes to the admins' code check
   instead). Low risk (no one gets a meet they shouldn't); could reuse
   180's host_lookalike_key.
5. Not a bug, noted for completeness: `sameSecret` hashes UTF-8, so two
   strings with different lone surrogates compare equal. HTTP headers can't
   carry lone surrogates, so the property test uses header-shaped strings.
