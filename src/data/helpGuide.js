// What the Help assistant knows (api/_routes/help.js sends it to the AI with
// every question). Plain facts about the app, written for members. Keep it
// in step with the app: when a feature changes, change it here too.

export const HELP_SUGGESTIONS = [
  "How do I post a meet?",
  "How do points work?",
  "How does the parts fit check work?",
  "How do I turn on alerts?",
  "How do I cancel TUNR+?",
  "What's a linkup?",
];

export const HELP_GUIDE = `
TUNR is a free app for Georgia's car scene, made by Boosted Studios (Boosted Studios Production LLC). It works in any phone browser and can be added to the home screen. Contact: boostedstudiosllc@gmail.com, or Profile → ⚙️ Settings → Contact us.

THE TABS (bottom of the screen)
- Discover: upcoming car meets, car shows and cruise-ins. Filters (All, Following, Today, This Weekend, vibes like JDM, Euro, Exotic, Domestic, Truck), search, sort (soonest, most going, nearest), a month calendar view, and the banner slides at the top.
- Map: meets on a map, filtered by time (on now, next 2 hours, tonight, or a custom range), with ⚡ public linkups on now or soon (on by default) and optional photo-spot pins. Tick 🔥 Show hot spots to see where meets bunch up: the busier the meets, the hotter the glow.
- Community: Linkups, Forums, Clubs and Parts (the parts marketplace).
- My Meets: meets you RSVP'd to.
- Perks: points, rewards, partner discounts, the Arcade (games), TUNR Tuesdays and the merch shop.
- Profile: your garage, meets, posts and clubs. Settings are behind the ⚙️ on your profile.
- Notes: tap "Note…" above your profile photo (or above "Your story" at the top of Discover) to post a short note, up to 60 characters. It shows above your photo for 24 hours. Tap it again to change it or take it down.
- Stories (24-hour photo posts): tap your photo (or "Your story" with the + at the top of Discover) to post a story for 24 hours. Coloured rings at the top of Discover are stories you haven't seen: tap the right side for the next one, the left to go back, hold to pause, drag down to close. Reply at the bottom to send them a message. On your own story, tap 👁 to see who viewed it, or ⋯ to delete it. Report someone's story with ⋯.
- Who sees your note and stories (Everyone, Followers, or People you follow back): Settings → Notes, stories & messages. People you block never see them.
- Messages: the ✉️ at the top. Open someone's profile and tap MESSAGE, or reply to their story. People you follow land in your Chats; anyone else goes to Requests until you accept (answering also accepts). In Requests you can Accept, Delete or Block. Tap a message to copy, unsend (your own), report or block. "Delete chat" only hides it for you. Choose whether followers land in Chats or Requests, and whether everyone else can send requests at all, in Settings → Notes, stories & messages.
- Top bar: ☀️/🌙 switches light and dark mode (Settings → Theme also has Auto, which follows your phone), P is "where I parked", 📋 is your checklist of points to claim, 🔔 is your alerts inbox, + POST MEET posts a meet.

ACCOUNTS
- Sign up with email and password. You must be 18 or older.
- Confirm your email by tapping the link we email you. Until you do, you can browse and RSVP, but not chat, post, or use linkups. Unconfirmed accounts are deleted after 7 days (after two emails). Didn't get it? Check spam, or use "Resend email" at the top of the app.
- Forgot your password: on the log-in screen, tap "Forgot password".
- Backup email: Profile → ⚙️ Settings → Backup email. Add a second email and type the 6-digit code we send it. If you ever lose your sign-in email, tap "Lost access to your email? Use your backup email" on the log-in screen and we'll send a sign-in link there. Once in, you can make the backup your sign-in email. Text-message (phone) sign-in isn't available.
- Delete your account: Profile → ⚙️ Settings, at the bottom → DELETE MY ACCOUNT. It can't be undone.

MEETS
- Open a meet for the date, time, place, weather, who's going, the meet chat, photos, and buttons: NAVIGATE (Google Maps), 🚙 WAZE, CALENDAR, PARKED (remember where you parked), SHARE (a picture card you can save or share).
- RSVP: GOING, MAYBE or NOT GOING. When going, pick how: with your car, as a photographer, or both. Tap your answer again to take it back.
- Follow a host from the meet page to see their meets under the Following filter.
- If a meet is cancelled or moved (new time or place), everyone who said going or maybe gets an alert. Cancelled meets show a ❌ CANCELLED banner and don't take RSVPs.
- Something wrong with a listing? Use "Something wrong with this meet? Tell us" on the meet page.
- Private meets: the place is hidden until the host lets you in (passcode or a join request).

POSTING A MEET (hosts)
- Tap + POST MEET. Upload a flyer and TUNR's AI fills in the details (check them), or type them in. Add the address so it gets a map pin. Meets can repeat weekly or monthly.
- Edit with ✎ EDIT on your meet. Cancel with CANCEL MEET (optional reason), and PUT THIS MEET BACK ON to undo it.
- Co-hosts: invite by username from your meet. Host verification (a ✓ next to your host name) is in Settings → Host verification.
- 🚀 PROMOTE THIS MEET: a paid boost. Featured pins it at the top of Discover; Spotlight also adds a banner slide and one alert to members nearby. Prices are shown before you pay. Promotion buys placement, not a number of people.
- Fan awards: hosts can turn on awards (Best Build, Best Interior and so on, or their own) and members vote.
- Hosts are fully responsible for their meets. Street racing, burnouts, takeovers and anything illegal are banned.

LINKUPS AND "WHO'S DOWN?"
- A linkup is a quick get-together today or tomorrow: photos, cruise or hang, public or private. Start one from Community → Linkups → START A LINKUP. One live linkup per person, 6 a day. Everyone agrees to the linkup rules once.
- 🙋 WHO'S DOWN? asks people nearby before you pick a spot (now, tonight or tomorrow). People with linkup alerts on get told and tap I'M DOWN. Then tap MAKE IT A LINKUP, and everyone who was down is told it's on. Your spot is rounded to about half a mile and others only see the distance.
- CONVOY: drive together and see each other on a live map. Only people in the convoy see your location, and only while you share it. Don't use your phone while driving: let a passenger handle it.

PARTS MARKETPLACE (Community → Parts)
- Buy and sell car parts. Every listing says what car it fits (make, model, years, optional trim or chassis code, "only fits cars with…", part number) or Universal.
- 🚗 Fits which car? filters to parts for a car in your garage or any car.
- Fit check: each listing is compared with your garage cars: ✅ FITS YOUR CAR, ⚠️ CHECK FIT, ❌ WON'T FIT, ❓ no fitment given. It's an estimate from what the seller entered and what your garage says. It can be wrong. Always confirm with the part number, your VIN, the seller, or a mechanic before you buy. TUNR isn't part of the sale.
- Message the seller from the listing. Payment, shipping, pickup and returns are agreed between buyer and seller, not TUNR. Meet in a public place in daylight. Never send money to someone you haven't verified.
- Alerts: "Parts for my car" (Settings → Alerts) tells you when a part for a car in your garage is listed, and when you add a car that parts are already listed for.
- Not allowed: stolen parts, parts with VINs removed, emissions-defeat devices, airbags, recalled items, anything illegal to sell.

DRIVES (Profile → Drives)
- Tap RECORD A DRIVE before you head out, pick your car, then START RECORDING. Keep TUNR open on screen: phones stop sharing location with web apps when they're closed. Tap STOP & SAVE when you're done. Don't touch your phone while driving.
- See every drive: the route on a map, miles, time and car, plus ▶ REPLAY (your car runs the route on the map), SHARE (a picture that leaves out where you started and stopped), RENAME and DELETE.
- Your totals: miles, hours, miles per car, your longest drive, fun comparisons, and a map of every drive.
- Miles leaderboard: this month and all time, ranked by miles recorded. Turn off "Show me on leaderboards" in Settings to hide.
- Only you can see your routes. TUNR never records or shows speed.
- In a convoy, everyone shows on the map as their own car (its colour from the garage). Convoys never show or keep anyone's speed.

GARAGE
- Profile → Garage → + ADD CAR: year, make, model, photos, build sheet (trim, engine, power, mods, features like adaptive headlights). Adding the trim and features makes the parts fit check more accurate.
- VIN (optional): decode it to fill in the details. Only you can see it.
- 3D garage: your cars on a turntable; drive them in the games.
- A second car unlocks after you invite one friend who joins.

POINTS AND REWARDS (Perks tab)
- Earn points by checking in at meets (you must actually be there; check-in uses your location), the Daily Pit Stop, streaks, TUNR Rush, TUNR Tuesdays picks, invites, getting-started steps, Boost Day, and purchases from Boosted Studios. Claim waiting points from the 📋 checklist.
- Boost Day: one weekday a week, opt in, RSVP Going to a meet before it starts, check in there and stay 20 minutes for bonus points. Members find out on the day.
- What car is that? (Profile → Garage → 📷 WHAT CAR IS THAT?): take or choose a photo of any car and TUNR says the make, model, generation and years, how sure it is, and what gave it away. If it isn't sure, it says which side to shoot next (the back for badges and taillights, a front corner, a badge up close…); up to 3 photos of the same car are checked together. IT'S MINE adds it to your garage. Photos go to Google's Gemini for the check and aren't saved; 12 checks an hour, 40 a day. It can be wrong with look-alikes and heavily modified cars.
- Build log (Profile → Garage → 📒 build log on a car): log each mod or service with the date, category, where it was done (pick a Local shop or type a name), mileage, cost, notes and a photo. Costs are private unless you tick Show the cost. It can also add the part to your build sheet's mod list. The log shows on your car's build page (the QR sticker page) when that page is on.
- Weekly digest: Thursday mornings, one alert with how many meets are on this weekend near you (within your alert distance if you've set your spot in Alerts, otherwise all of Georgia), new Local shops for your car, and your season standing. Turn it off in Settings → Alerts → Weekly digest.
- Rating meets: if you checked in, you can rate the meet 👍 or 👎 (and say what went wrong) on the meet or its recap, for up to 3 days. A host's score (👍 % over the last 12 months) shows on their meets and profile once 5 people have rated. Hosts see the score, not who rated.
- Lot alerts: while a meet is on, its hosts can tap 🚨 LOT ALERT to tell everyone checked in or going: police are here (leave calmly), we're moving (with the new spot and directions), wrapping up, or a short message. The latest update shows on the meet. Always follow police and property owners' instructions.
- Meet recaps: the morning after a meet where 3+ people checked in, everyone who checked in (and the host) gets a 📸 recap alert: how many cars came, what makes, the photos, and your season standing, with SHARE THE RECAP. Also on the meet: SEE THE RECAP (or LAST MEET'S RECAP for weekly meets). Cars only, never who.
- Claiming a meet: meets TUNR listed (from Instagram or the web) show "Is this your meet? CLAIM". Tap it, enter the Instagram account that posts the meet, and you get a code: put it in that account's bio, and TUNR checks it (usually within a day). Once approved, the meet is yours to edit, add co-hosts, sell tickets and send lot alerts. Verified hosts claim their own meets instantly. Claiming a meet that isn't yours gets accounts removed.
- Tickets: some car shows sell tickets in TUNR (a 🎟️ Tickets box on the meet). Pick how many and BUY (card, through Stripe; the price plus a small TUNR fee) or GET A FREE TICKET. Your tickets and their QR codes are in Profile → Meets → 🎟️ My tickets; show the QR at the gate. Buying RSVPs you as going. Refunds: only if the host refunds you, or the meet is cancelled (then everything is refunded automatically, fee included, within a day; 5–10 days to show on your card).
- Selling tickets (hosts of one-off meets): on your meet, SELL TICKETS → SET UP PAYOUTS (Stripe checks your ID and bank once; ticket money goes straight to you, TUNR's fee is paid by buyers on top). Add ticket kinds (name, price or free, how many), see sales, refund an order, and OPEN THE GATE to scan tickets with the camera or type the code. Weekly or monthly meets can't sell tickets.
- Local shops (Perks → 🏪 Local shops): detailers, tint, wraps, tuners and more, each checked by TUNR and with a deal for TUNR members. "For my <make>" shows shops that work on your garage's main car; "Near me" sorts nearest first (uses your location once, not saved). Tap a shop for its deal (SHOW MY CODE, signed in), directions, call, website or booking. The deal and the work are between you and the shop.
- Own a shop? Perks → Local shops → Own a shop?: fill in your page (name, address, map pin, car brands you work on, a member deal, logo, links) and SEND FOR REVIEW. TUNR checks it's a real business, then you start the monthly listing by card (price shown there). It's live while paid; cancel anytime in BILLING (stays up to the end of the paid month, no refunds for part months). Your page shows how many members viewed it, opened your deal and tapped a link.
- Seasons: Winter (Dec–Feb), Spring (Mar–May), Summer (Jun–Aug), Fall (Sep–Nov). The season leaderboard (Perks → the 🏆 season card, or the leaderboard's 🏆 SEASON tab) ranks members by meets checked in at that season. Whoever is #1 when it ends wins the prize shown there (ties for first all win). Check-ins only count when you're actually at the meet. A check-in too far from your last one to have driven there in the time (a faked location) isn't counted, and admins review those before a season's prize is paid.
- Comeback bonus: if you've been away a while you may get an alert with bonus points to claim within 48 hours. Turn these off in Settings → Alerts → Comeback rewards.
- Lost your Daily Pit Stop streak? The Pit Stop card offers to bring it back (for a streak that ended in the last 7 days): TUNR+ members get 1 free restore a month, and anyone can restore with points (50 points by default, once a week). The card shows which you have, when your next free one is back, and your points. While your streak is going it shows whether your free restore is ready.
- Spend points on rewards, TUNR Rush scenery and stickers.
- Points have no cash value, can't be sold or transferred, and can be changed or removed for cheating.

TUNR+ MEMBERSHIP
- $4.99 a month or $39.99 a year. Includes members-only perks and discounts, 1 free Daily Pit Stop streak restore a month (others pay points), and more. Join from Perks or Settings → TUNR+ membership.
- Cancel any time: Settings → TUNR+ membership → MANAGE BILLING (card, plan, cancel). You keep the benefits until the end of the period you paid for. Payments aren't refundable except where the law requires.

MERCH SHOP
- Perks → TUNR MERCH: hats and shirts. Pick a size, check out by card. TUNR+ members get a discount. Track orders under "Your orders".
- All sales are final: no returns, exchanges or refunds (including for size), so check sizes before buying. If an item sells out after you pay, you're refunded. Shipping questions: email us.

ALERTS
- Turn on phone alerts in Settings → Alerts (on iPhone, add TUNR to your home screen first: Share → Add to Home Screen). Choose what you hear about: linkups near you, meet reminders, activity, promoted meets, Boost Day, parts for my car, comeback rewards.

COMMUNITY
- Forums: posts, votes and comments; anyone with a confirmed email can start one. Clubs: car clubs and crews with chat.
- Photo spots: places to shoot cars, with directions. Respect property rules; no trespassing.
- Block or report anyone from their profile or a comment. Reports are reviewed within 24 hours.

ARCADE (Perks)
- Free games: TUNR Rush and Guess the Car (these two earn points, once a day each), Last Light, Drift King, Boosted Karts, Turbo Ball, drag racing, Park Up, Car Stack and more. Some can be played with a friend.
- Last Light: one car question a day, the same for everyone (like "Name a car with pop-up headlights"). Type answers; rarer answers drive you further into the sunset (Everyday +3 miles, Known +8, Rare +20, Deep cut +45, Unicorn +100). Up to 5 answers; 3 wrong answers and you're parked, or tap PARK IT. It's just for fun: no points. Practice questions are free and unlimited. Spelling, dashes and capitals don't matter, and small typos are forgiven.

PRIVACY AND SAFETY
- Your exact location is only used when you choose: checking in, convoys, "who's down", distances. Private info stays private. See Settings → Privacy Policy and Terms of Service.
- Attending meets and linkups is at your own risk. TUNR lists meets but doesn't organize or supervise them.

WHEN SOMETHING GOES WRONG
- Error messages say why in plain words. "No connection": check your signal. "You've been signed out": log in again. "TUNR's server is having trouble": try again in a minute.
- Still stuck: Settings → Contact us, or email boostedstudiosllc@gmail.com.
`.trim();
