# TUNR legal and accessibility checklist

Checked December 6, 2026 against a common 20-point "so your site doesn't get sued" list.
This is a self-check, not legal advice: a lawyer should still review the terms, privacy policy
and scratch cards (see DEVELOPER_HANDOFF.md, section 9.1).

| # | Item | Status | Where |
|---|------|--------|-------|
| 1 | Privacy policy | ✅ Detailed and specific. Device storage and Mapbox added Dec 2026 | `src/components/PrivacyPolicy.jsx` |
| 2 | Terms | ✅ Clickwrap: every new account reads and agrees, and the version and time are recorded | `TermsOfService.jsx` |
| 3 | Cookie policy | ✅ "Cookies and storage on your device" section in the privacy policy | Privacy policy |
| 4 | Cookie consent | ✅ Not needed: no ad or tracking cookies, only storage the app needs. Revisit if analytics or ad tools are added | — |
| 5 | Refund policy | ✅ Per product: membership (11), stickers (12), merch (15), promotions, tickets and shop listings (16) | Terms |
| 6 | Form consent | ✅ Terms agreed at sign-up. Forms say what their data is used for | `AuthForm.jsx` |
| 7 | Only necessary data | ✅ No background location, check-ins keep only the distance, sign-in addresses partly hidden, 90-day expiry | Privacy policy |
| 8 | Analytics | ✅ First-party only (`analytics_events`). No third-party trackers | `src/lib/store.js` |
| 9 | Third-party embeds | ✅ Fonts now ship with the app, not from Google. Mapbox performance reports off and its credit shown on every map | `src/main.jsx`, maps |
| 10 | Accessibility | 🟡 Good basics: zoom allowed, reduced motion, labelled icon buttons, keyboard focus ring (added). A full screen-reader pass hasn't been done | `App.jsx` styles |
| 11 | Alt text | ✅ Every `<img>` has alt text | — |
| 12 | Colour contrast | ✅ Dim grey text raised to WCAG AA (4.5:1) in both themes, enforced by a test. Games stay dark by design | `test/contrast.test.js` |
| 13 | Keyboard-friendly forms | 🟡 Focus ring added. Many fields are named only by their placeholder text, which screen readers read, but real labels would be better | — |
| 14 | Clear button labels | ✅ ✕ and icon buttons have spoken labels | — |
| 15 | Fake reviews | ✅ Only members who checked in can rate a meet, and never their own. The made-up starter attendance counts were zeroed (migration 079) | `150_meet_ratings_and_lot_alerts.sql` |
| 16 | Unsupported claims | ✅ "Every meet" wording softened. Shop "Checked by TUNR" and promoted meets are explained in the terms | `public/llms.txt`, `api/_lib/seo.js` |
| 17 | Business details | ✅ LLC name and contact email in the terms and privacy policy. 🟡 No mailing address (optional) | `src/lib/contact.js` |
| 18 | Image copyright | ✅ Guess the Car photos carry their Wikimedia credit and licence. Meet flyers come only from pages that gave permission. Takedown process in terms section 9. 🟡 DMCA agent not registered | Terms 9 |
| 19 | Local laws | 🟡 Georgia law and courts, 18+ only. Scratch cards need a lawyer's view (handoff 9.1) | Terms 19, 27 |
| 20 | Other risks | 🟡 Driving-safety and convoy wording is in place (terms 17). Ticket and shop money goes through Stripe | Terms |

## Owner to-dos
- **Register a DMCA agent** with the US Copyright Office: about $6 for 3 years, at dmca.copyright.gov. Without it, TUNR doesn't get the legal "safe harbor" for photos members upload. After registering, add the agent's name to terms section 9.
- **Lawyer review** of the terms, privacy policy and scratch cards before charging money at scale (already on the deadline table).
- *Optional:* add a business mailing address to the terms' contact section.
