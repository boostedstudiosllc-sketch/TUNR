// Required before an App Store submission, and required by the stores'
// privacy labels. Kept plain and specific — a policy that describes something
// the app doesn't do is worse than none.

import { CONTACT_EMAIL, LEGAL_ENTITY } from "../lib/contact.js";

const body = { fontFamily: "'Barlow', sans-serif", fontSize: 13, color: "var(--n-aaaaaa)", lineHeight: 1.7 };
const heading = {
  fontFamily: "'Barlow Condensed', sans-serif",
  fontSize: 13,
  fontWeight: 800,
  letterSpacing: 1.5,
  color: "#0080F0",
  marginTop: 20,
  marginBottom: 6,
};

export default function PrivacyPolicy({ onClose }) {
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        top: "env(safe-area-inset-top)",
        zIndex: 300,
        background: "var(--n-0a0a0a)",
        maxWidth: 430,
        margin: "0 auto",
        display: "flex",
        flexDirection: "column",
        fontFamily: "'Barlow Condensed', sans-serif",
        color: "var(--n-f0f0f0)",
      }}
    >
      <div style={{ padding: "20px 20px 16px", borderBottom: "1px solid var(--n-1a1a1a)", flexShrink: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
          <div>
            <div style={{ fontSize: 26, fontWeight: 900, letterSpacing: 0.5 }}>PRIVACY POLICY</div>
            <div style={{ fontSize: 11, color: "var(--n-555555)", letterSpacing: 1.5, marginTop: 2 }}>
              LAST UPDATED DECEMBER 2026
            </div>
          </div>
          <button aria-label="Close"
            className="close-btn"
            onClick={onClose}
            style={{
              background: "var(--n-1a1a1a)",
              border: "1px solid var(--n-2a2a2a)",
              color: "var(--n-ffffff)",
              borderRadius: "50%",
              width: 32,
              height: 32,
              fontSize: 16,
              flexShrink: 0,
            }}
          >
            ✕
          </button>
        </div>
      </div>

      <div style={{ flex: 1, overflowY: "auto", padding: "4px 20px 40px" }}>
        <div style={body}>
          TUNR is operated by {LEGAL_ENTITY}. This policy covers the app and the website.
        </div>

        <div style={heading}>WHAT WE COLLECT</div>
        <div style={body}>
          <strong>If you create an account:</strong> your email address, the username you pick, and
          the city on your profile. If you sign in with Google, Google shares your name and email
          address with us. We also record which link you signed up through (for example, one
          posted on TikTok or Instagram), and each time you agree to our terms: which version, when,
          and how. If you add a backup email, we keep it to send you a sign-in link if you lose
          your main email, and nothing else. You can remove it any time in Settings → Backup email.
          <br />
          <br />
          <strong>Requests about a listing:</strong> if you ask us to remove, fix or hand over a
          meet we listed, we keep the name and contact details you give us so we can reply, and
          the IP address the request came from, so we can limit spam.
          <br />
          <br />
          <strong>What you do in the app:</strong> the meets you RSVP to, meets you post, comments
          you write, hosts and people you follow, who follows you, accounts you block or restrict, your 👍/👎 on messages, photos you upload, perks you redeem, and
          any request to join a private meet or to be verified as a host — including the Instagram
          account you tell us runs your meets. If you turn on the photographer badge, the photo page
          you link, and which car owners confirmed you shot their car.
          <br />
          <br />
          <strong>Forums and clubs:</strong> forums and clubs you start, your posts, comments,
          photos and votes, the forums you follow, the clubs you're in (and your role), club chat
          messages, and anything you report.
          <br />
          <br />
          <strong>Notes, stories and messages:</strong> your note and when you posted it; your story
          photos, captions and the meet you tagged, and who looked at each one; your direct messages,
          who they're with, when each was read, requests you accepted or deleted, and your settings
          for who sees your note and stories and who can message you. Before a story leaves
          your phone, TUNR re-saves it, which removes its location and camera details.
          <br />
          <br />
          <strong>Linkups:</strong> linkups you post (the spot, its map pin, the time and your note),
          the ones you join or ask to join, how you're coming, and messages in linkup chats.
          <br />
          <br />
          <strong>Sign-ins:</strong> when you sign in, the kind of device and browser (like
          "Safari on iPhone") and a partly hidden network address (like 203.0.113.x), kept 90 days
          so you can spot a sign-in that wasn't you. To protect your account we also count wrong
          passwords for your email and for the network address they came from (10 in a row locks the
          account for 30 minutes; the count clears when you sign in or reset your password), and keep
          scrambled, one-way copies (hashes) of your last 24 passwords so you can't reuse them. We
          never store or see your actual password. A custom alert sound you record stays on your
          device; it isn't sent to us.
          <br />
          <br />
          <strong>Messages to us:</strong> what you send through Contact us or the Suggestion box,
          the topic, an optional reply email, and your device type, so we can answer and fix
          problems. A Boosted Detailing request also includes what you'd like done, your car,
          and, if you add them, when works, your area and a phone number, used only to answer
          that request.
          <br />
          <br />
          <strong>Leaderboards:</strong> unless you turn it off (Settings → Privacy and safety →
          Show me on leaderboards), your username, photo and your weekly check-in streak or this
          month's check-in count can appear on TUNR's public leaderboard. It never shows which
          meets you went to or where you were.
          <br />
          <br />
          <strong>“Scan my build” pages:</strong> only if you turn one on for a car, anyone with the
          link or the QR sticker can see that car's photo, year, make, model, build notes and your
          username. We count scans; to skip repeats we keep only a one-way scrambled code made
          from the scanner's account or network address, never the address itself. Turn the page
          off any time in your garage.
          <br />
          <br />
          <strong>Invites:</strong> your invite code, and if you joined through a friend's link,
          that you did. Your friend sees your username and whether you've confirmed your email, so
          it can count toward their unlocks.
          <br />
          <br />
          <strong>Points:</strong> the meets you check in at and when, how far you were from the
          meet's pin, the points cards you add and any sale we record for you (what it was for,
          the order or card number and the amount), any missing-points report you send (the
          order number, the email you bought with and your note, used only to find that order), your points history, and the rewards you claim with their claim codes.
          <br />
          <br />
          <strong>TUNR Rush:</strong> each run you play while signed in (when it started and
          ended, the level, the distance and score, which of your cars you drove, and the moments
          you changed lanes, which our server uses to replay the run and check it, and which
          become your ghost on later tries that day), the level you
          pick each day and how many tries you've used, the paint, body,
          wing, wheels and ride height you pick for each car (they show on that car in your 3D
          garage, which anyone viewing your profile can see), and the scenery you unlock with points. Your best run this week and of all time can appear on the
          game leaderboards with your username and car, unless you turn off “Show me on leaderboards”.
          <br />
          <br />
          <strong>Last Light:</strong> the answers you type for today's question go to our server to be
          checked; we keep the ones that counted, your misses and miles for that day, and a count of how
          many drivers gave each answer (shown as a percentage, never who). Practice answers aren't kept.
          <br />
          <br />
          <strong>Other arcade games:</strong> Park Up, Drift King, Boosted Karts and Turbo Ball save your stars, best laps,
          finishes, settings and which of your cars you picked on your device only. Nothing about those games is sent to us.
          <br />
          <br />
          <strong>Sticker orders:</strong> if you order a printed QR sticker, the car it's for,
          the name and mailing address you give, how you paid (card or points) and the price, the
          order's status, and the tracking number once it's mailed. We use these only to make,
          mail and help with your order.
          <br />
          <br />
          <strong>Location:</strong> only at the moment you tap something that needs it, and only
          while the app is open. We don't track your location in the background, even if your
          phone's setting for TUNR (or your browser) is “Always”. Without location, the features
          that need it (meet check-ins and points, distances, nearby-linkup alerts, “I'm here
          now”) don't work; everything else does.
          Showing distances to meets uses your coordinates in your browser only; they aren't sent
          to us. If you set your location for linkup alerts, we save it rounded to about half a
          mile, with the distance you chose, to work out which linkups are near you; it's never
          shown to anyone. If you tap "I'm here now" when posting a linkup, that spot is the
          linkup's location.
          When you check in at a meet for points, your location is sent once to confirm you're
          within a quarter mile of the meet; we keep only how far you were from it, not where
          you were. To stop faked locations, a check-in is compared with your last one: if the
          two meets are too far apart to have driven between in the time, it isn't counted and
          admins see the two meets, the miles and the minutes (kept for review).
          <br />
          <br />
          <strong>Alerts:</strong> the alerts we've sent you, whether you've read them, your alert
          settings, and, for each device you turn alerts on, the delivery address your browser
          gives us for it.
          <br />
          <br />
          <strong>Usage events:</strong> basic records of actions like opening the app, searching,
          RSVPing, and sharing, so we can tell which parts of the app are useful. These are linked
          to your account if you're signed in.
          <br />
          <br />
          <strong>When you last opened TUNR:</strong> so we can send a "comeback" alert (and
          sometimes bonus points) if you've been away a while. Turn these off in Alerts.{" "}
          <strong>Error reports:</strong> when something fails, the technical reason, the screen
          it happened on and your browser type go to a log only our admins can see, so we can fix
          it. Passwords, codes, card numbers and email addresses are removed first.{" "}
          <strong>Drives</strong> you record: the route's shape (not the time at each point, so not
          your speed), when it started and ended, and the car. Only you can see routes; the miles
          leaderboard shows only your username and total miles. Shared pictures leave out where a
          drive started and ended. Delete a drive any time.{" "}
          <strong>Your car's VIN</strong> (optional) is visible only to you, and is sent to the US
          government's NHTSA database to decode it.
        </div>

        <div style={heading}>WHAT WE DON'T COLLECT</div>
        <div style={body}>
          No background or continuous location. No contacts, no photo library beyond the images you
          choose to upload. No advertising identifiers, and no third-party ad or tracking networks.
          We don't sell your data, and we don't share it for advertising.
        </div>

        <div style={heading}>COOKIES AND STORAGE ON YOUR DEVICE</div>
        <div style={body}>
          TUNR doesn't use advertising or tracking cookies, so there's nothing to opt in to. It
          saves only what the app needs on your phone or browser: that you're signed in, your
          settings (like light or dark mode and the tab you were on), game saves, "where I parked",
          a custom alert sound, and a copy of the app so it opens fast and works with a weak
          signal. Clearing your browser's data for TUNR, or deleting the app, removes it. Our
          fonts are served by us, not Google. Mapbox keeps the map-load ID described below.
          Stripe's checkout page and "Continue with Google" are run by those companies and may
          set their own cookies on their own pages.
        </div>

        <div style={heading}>WHAT'S PUBLIC</div>
        <div style={body}>
          Your username, your profile, the cars in your garage (and how you've styled them in your 3D
          garage), the meets you post, your comments,
          and your badges (Day 1 and its member number, founding host) are visible to everyone. If
          you're a verified host, the Instagram account linked to your host name is public too.
          Your email addresses (sign-in and backup) are never shown to other users.
          <br />
          <br />
          <strong>RSVPs:</strong> when you RSVP with a car, that meet's attendee list shows the
          car's <strong>make and model only</strong> — not your name, handle, photo, or anything
          else about you or the car. Totals are shown on the meet. Who RSVP'd is not published.
          <br />
          <br />
          The address of a private meet, and its attendee list, are only visible to its host and to
          people who have been let in.
          <br />
          <br />
          <strong>Linkups</strong> are only shown to signed-in users. On a public linkup, the spot
          and who's in are visible to them; on a private one, only the kind, rough area and time
          are, until the poster accepts you. Linkup chats are visible only to the people in the
          linkup. Forum posts and comments, and who wrote them, are public; votes are counted
          but who voted isn't shown, and the forums you follow are private. A public club's member
          list is public; a private club's is visible only to its members. Clubs you're in show on
          your profile unless you turn that off. Club chat is visible only to the club's members.
          <br />
          <br />
          <strong>Notes and stories</strong> (24-hour photo posts) are seen by everyone signed in, your followers, or only
          followers you follow back, whichever you choose in Settings; people you block never see
          them. Only you see who viewed your story. <strong>Direct messages</strong> are seen only by
          the two people in the chat. TUNR's team doesn't read them; the one exception is a message
          someone reports to us, which our team sees (that message only) to decide whether it breaks
          the rules. A message request can be read by the person you sent it to before they decide whether to accept it.
          Your 📸 photographer badge, its link and whether TUNR has verified you are public.
          <br />
          <br />
          <strong>Perks:</strong> when you redeem a perk we record that you did. Partner businesses
          are only ever told how many times their offer was used — never who used it.
        </div>

        <div style={heading}>WHO ELSE HANDLES IT</div>
        <div style={body}>
          <strong>Supabase</strong> stores the database, accounts and uploaded photos.{" "}
          <strong>Vercel</strong> hosts and serves the app. <strong>Mapbox</strong> renders maps —
          when a map loads, Mapbox receives the area being displayed and your network address, and
          keeps a random ID on your device so it can count map loads (it bills us by them). We've
          turned off its optional performance reports.{" "}
          <strong>Google</strong> handles sign-in if you choose "Continue with Google".{" "}
          <strong>Google</strong> also reads a flyer when you post a meet from one: the flyer image and
          any caption you paste are sent to its Gemini AI to pick out the details. On the free tier
          we use, Google may use what's sent to improve its products, so only use it for flyers that
          are public anyway. <strong>TUNR Help</strong> (the help chat) sends your question and the
          conversation so far to Gemini to answer it; we don't store the questions, only how many
          were asked each day, so don't type private details into it.{" "}
          <strong>Apple, Google and Mozilla</strong> carry alerts to your device
          if you turn them on — their push services receive the alert (encrypted) and deliver it.
          <br />
          <br />
          <strong>Car spotter:</strong> photos you check with "What car is that?" are sent to Google's
          Gemini to identify the car and aren't stored by TUNR; we keep only that a check happened (for the
          daily limit). It's told to ignore number plates and people. Google handles the photos under its
          own terms and, depending on our plan with it, may keep or review them to improve its services.
          <br />
          <br />
          <strong>Tickets:</strong> if you get a ticket, the meet's hosts see your username, what you bought and
          when it was scanned at the gate. Hosts who sell paid tickets give their identity and bank
          details to Stripe (not to TUNR) to get paid; TUNR keeps only their Stripe account id and whether
          it can take payments.
          <br />
          <br />
          <strong>Local shops:</strong> if you list a shop, its page (name, address, map pin, links,
          deal) is public; your TUNR account isn't shown on it. For your stats we count, once a day, which
          signed-in members viewed your page, opened your deal or tapped a link, and show you only the
          totals, never who. "Near me" in Local shops uses your location once, on the phone, to sort
          shops; it isn't saved.
          <br />
          <br />
          <strong>Payments:</strong> paying by card for a sticker, a membership, a promoted meet, a
          shop listing or a ticket happens on a payment processor's checkout page, such as Stripe's. The
          processor collects your card details; we never see or store your full card number.{" "}
          <strong>Printing and mailing:</strong> to make a sticker we send its design to a print
          shop, and your name and mailing address go to whoever mails it (the print shop or the
          postal carrier), only to deliver it.
          <br />
          <br />
          Each is a processor acting on our behalf, and each has its own privacy policy.
          <br />
          <br />
          <strong>Instagram:</strong> if you ask to be verified as a host, we may contact the
          Instagram account you named through Instagram direct messages, from our own account.
          <br />
          <br />
          <strong>Meets imported from Instagram:</strong> we automatically list meets from new
          posts on TUNR's own Instagram account and on meet pages that have given us permission.
          We read those posts through Instagram's official tools (run by Meta), and their flyers
          and captions go through the same Google Gemini reading as posting a meet. This uses only
          those pages' posts, never your Instagram account or anything about you.
        </div>

        <div style={heading}>HOW LONG WE KEEP IT</div>
        <div style={body}>
          Your account data is kept until you delete your account. Reports of a meet are kept after
          the meet is gone so repeated problems can be spotted. Usage events are kept in aggregate.
          We keep a running tally of RSVPs (which meet, which answer, and when — never who) and of
          meet views, so hosts' numbers survive people changing their answer or leaving; it can't
          be traced back to you. If you don't confirm your email within 7 days of signing up, your
          account and everything saved to it are deleted automatically (after a reminder email); we
          keep only a daily count of how many accounts were removed. Alerts are deleted after 60 days.
          Sticker orders, with their mailing address, are kept so we can help with an order and
          are removed with your account. Linkups and their chats are kept
          after they end so problems can be looked into, and are removed with your account.
          Notes show for 24 hours. Stories show for 24 hours and their photos are deleted from our
          storage within about a day after that. Direct messages are kept until the sender unsends
          them or either person deletes their account; "Delete chat" hides a chat for you only.
          The record of which terms you agreed to, and when, is kept for as long as your account
          exists. Error reports are kept 30 days, comeback offers 60 days, and Help keeps only a
          daily count of questions, for a week.
        </div>

        <div style={heading}>DELETING YOUR ACCOUNT</div>
        <div style={body}>
          Profile → Delete account. It's immediate and can't be undone. Your profile, RSVPs,
          comments, follows and any meets you posted are removed. If you were a verified host, the
          host name is released.
        </div>

        <div style={heading}>YOUR CHOICES</div>
        <div style={body}>
          You can edit your username and city at any time, delete your own comments, block other
          accounts, decline the location prompt (the app works without it), and delete your account.
          If you'd like a copy of your data or have a question about any of this, email us and we'll
          sort it out.
        </div>

        <div style={heading}>CHILDREN</div>
        <div style={body}>
          TUNR is for adults — you must be 18 or older to use it — and we don't knowingly collect
          data from anyone younger. If you believe someone under 18 has created an account, email us
          and we'll remove it.
        </div>

        <div style={heading}>CHANGES</div>
        <div style={body}>
          If this policy changes in a way that matters, we'll say so in the app rather than quietly
          updating the date at the top.
        </div>

        <div style={heading}>CONTACT</div>
        <div style={body}>
          Questions about your data, or anything in this policy:{" "}
          <a href={`mailto:${CONTACT_EMAIL}`} style={{ color: "#0080F0" }}>
            {CONTACT_EMAIL}
          </a>
        </div>
      </div>
    </div>
  );
}
