# Process: fewer steps, fewer ways to fail

Written 25 December 2026 from `BRIEF.md` and the first database schema, before the screens existed. Step counts are
**counted from the design**. Scores and triggers are **judgement**. Nothing here was measured on users; there are none yet.

A *step* is one thing a person does: open, switch app, fill a field or tap. "Before" is the brief as first written.
"After" is the design with the changes below, which were requested from the builders and still need checking in the finished screens.

## The four flows

| Flow | Before | After | What went |
|---|---|---|---|
| A. Stranger to a working page, link shared | 16 | **10** | Proving the same email address twice |
| B. Sender opens link to message sent | 5 | **4**, then 3 on return visits | Choosing a loudness; retyping your name |
| C. Message sent to "Got it" | 3 | **3** (2 later, from a push button) | Nothing yet; the sender's blind spots are fixed instead |
| D. Guest sender to sign-up requested | 4, unprompted | **2**, prompted | Leaving the page to find the sign-up form |

### A. Stranger to first channel verified and link shared
1. Open landing page. 2. Type email. 3. Submit. 4. Switch to mail. 5. Tap link. 6. Confirm. 7. Type name and handle.
8. Claim. ~~Choose email channel. Type the same address. Submit. Switch to mail again. Come back and type the code. Submit.~~
9. Tap share. 10. Send it to someone.

- **Waste:** over-processing (address proved twice), waiting (a second email), motion (three more app switches or forms).
- **Kept on purpose:** the confirm tap (6). Mail scanners open links, so a link that signs in by itself would be spent early.
- **Time zone** comes from the browser. It is never a question.
- **Bottleneck:** the arrival of one email. No screen can fix that; the mail provider and its domain records can.

### B. Sender opens the link to message sent
1. Open link. 2. Type message. 3. Type name. ~~Choose loudness.~~ 4. Send.

- **Waste:** a forced decision. Preselect `fuss`, or the receiver's maximum if lower; it stops itself at "Got it".
- **Dead end removed:** new pages accept guests. With guests off by default, a freshly shared link would fail its first visitor.

### C. Message sent to acknowledged
Receiver: 1. Notice. 2. Tap the link. 3. Tap "Got it". A page load must never count as "Got it", so two taps is the floor for a link.

- **Built-in waiting:** `fuss` waits 60 s between channels, so channel *n* starts *n* - 1 minutes in. Order matters more than speed:
  the easiest channel to notice goes first and sign-up email goes last.
- **Defect:** a held, unanswered or failed message that looks "sent". There are now four plain states: trying, acked, unanswered, failed.
  Quiet hours show as "held".
- **Defect:** a guest closes the tab and never learns the answer. The status key is now kept in the browser.

### D. Growth loop
Receivers must have a page, so the ack page mostly talks to existing members. **The person without a page is the guest sender.**
1. Status turns to "Got it". 2. Type email there. 3. Submit. Then flow A from step 4. (Steps 2 and 3 are the two counted.)

- **Waste:** the right offer shown to the wrong person. The ack page now says "Share your page", which feeds the same loop.

## Changes requested

| # | Change | Kind | Flow |
|---|---|---|---|
| 1 | Confirmed sign-up email becomes a verified channel, once, at account creation; guests on by default; other channels sort above it | Delete | A, B, C |
| 2 | Four fixed message states, "held" shown honestly, status key kept in the browser | Clarify | C |
| 3 | Sign-up prompt moves from the ack page to the sender's status view; optional `ref` on login so it can be counted | Move | D |

**Next, in this order, only if the numbers ask for it:** "Got it" button on the push notification itself; preselected `fuss` and a
remembered name if not already built; a one-time prompt to add push right after the first link is shared.

## What could go wrong (FMEA)

S = harm, O = likelihood, D = how hard it is to notice, each 1 (low) to 10 (high). RPN = S x O x D.
**All scores are judgement, not measurement.** Use them for order, not as facts. Any S of 9 or more gets a test whatever its RPN.

| Flow | Failure | S | O | D | RPN | Control |
|---|---|---|---|---|---|---|
| C | Provider accepts it, the person never sees it | 8 | 6 | 7 | 336 | Say "sent", never "seen"; several channels; `unanswered` state; metric 3 |
| A | Sign-in email lands in spam | 8 | 5 | 7 | 280 | Mail domain records; "check spam" on the wait screen; weekly test sign-up |
| D | Loop never starts, nobody notices | 6 | 6 | 6 | 216 | Prompt on the status view; metric 5 |
| C | Used to harass the page's owner | 9 | 5 | 4 | 180 | Loudness limit, block, pause, rate limits; metric 4 |
| C | Worker stops; messages wait in silence | 9 | 3 | 6 | 162 | Overdue rows count as defects in metric 2, checked every 5 minutes |
| C | Link previewer triggers "Got it" | 9 | 4 | 4 | 144 | GET never acks; test it |
| C | Quiet-hours hold is read as delivered | 7 | 5 | 4 | 140 | "Held for quiet hours" on the status view |
| C | Same message sent twice after a crash | 5 | 3 | 7 | 105 | Claim the row before sending; crash test. Exactly-once is impossible with outside providers |
| B | Shared link refuses its first guest | 7 | 3 | 5 | 105 | Guests on by default; refusal says why |
| C | SMS or voice bill runs away | 9 | 3 | 3 | 81 | Global daily caps; prepaid provider balance |

## Control plan: five numbers

Every query was run on the first schema with made-up rows; it returns totals only, never a person. Times are epoch milliseconds.
Triggers are starting guesses. After four weeks of real use, replace each with your own normal range.
**Under 30 cases in a window, read the cases one by one; a percentage would be noise.**

**1. Activation.** Share of new accounts that received a message from someone else within 24 hours. Weekly.
*Act below 40%:* sign up yourself on a phone and stop where it hurts. Change that step only.
```sql
SELECT count(*) AS new_users, round(100.0 * avg(EXISTS (SELECT 1 FROM messages m WHERE m.receiver_id = u.id
  AND m.sender_id IS NOT u.id AND m.created_at <= u.created_at + 86400000)), 1) AS pct
FROM users u WHERE u.created_at BETWEEN unixepoch() * 1000 - 691200000 AND unixepoch() * 1000 - 86400000;
```
**2. Delivery defects by channel.** Failed, or over 2 minutes late, as a share of all due in 24 hours. Every 5 minutes.
*Act above 5% on a channel, or on any late row:* late means the worker, failed means the provider; read `reason`, then stop offering that channel.
```sql
SELECT type, count(*) AS due, sum(state IN ('waiting', 'sending')) AS late,
  round(100.0 * avg(state <> 'sent'), 1) AS defect_pct
FROM deliveries WHERE state IN ('sent', 'failed') AND changed_at > unixepoch() * 1000 - 86400000
  OR state = 'waiting' AND due_at < unixepoch() * 1000 - 120000
  OR state = 'sending' AND changed_at < unixepoch() * 1000 - 120000
GROUP BY type;
```
**3. Got-it rate.** Of messages that got out, share acknowledged within 10 minutes of the first send. The promise, as a number. Weekly.
*Act below 60%:* split by channel count and first channel type; fix the order or the add-a-channel prompt before adding loudness.
```sql
SELECT count(*) AS messages, round(100.0 * avg(ifnull(acked_at <= first_sent + 600000, 0)), 1) AS pct
FROM (SELECT m.acked_at, min(d.changed_at) AS first_sent FROM messages m
  JOIN deliveries d ON d.message_id = m.id AND d.state = 'sent'
  WHERE m.created_at > unixepoch() * 1000 - 604800000 GROUP BY m.id)
WHERE first_sent < unixepoch() * 1000 - 600000;
```
**4. Blocks per 100 messages.** The harm brake on everything else. Daily. *Act above 2, or on any report of a threat:* tighten guest limits first.
Growth work stops while this is over the line.
```sql
SELECT (SELECT count(*) FROM messages WHERE created_at > t) AS messages, round(100.0 *
  (SELECT count(*) FROM blocks WHERE created_at > t) / nullif((SELECT count(*) FROM messages WHERE created_at > t), 0), 1) AS per_100
FROM (SELECT unixepoch() * 1000 - 604800000 AS t);
```
**5. Loop yield.** New accounts from the status view per 100 answered guest messages. Weekly.
*Act below 3 for two weeks:* change one thing on the status view (words, place or timing), then wait a full week.
```sql
SELECT (SELECT count(*) FROM users WHERE source = 'status' AND created_at > t) AS new_pages, round(100.0 *
  (SELECT count(*) FROM users WHERE source = 'status' AND created_at > t) / nullif((SELECT count(*) FROM messages
  WHERE sender_id IS NULL AND acked_at > t), 0), 1) AS per_100
FROM (SELECT unixepoch() * 1000 - 604800000 AS t);
```

**Blind spots.** Sign-in links that were never opened leave no lasting record, so metric 1 starts after the inbox. Unblocking and
deleting an account erase their rows. A sender whose account was deleted looks like a guest. Metric 5 misses people who sign up later from the landing page.
