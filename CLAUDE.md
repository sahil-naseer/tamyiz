# TAMYIZ website

The online shop for TAMYIZ™ (co-founded by Sahil and Basit): PDF e-books that Sahil adds himself on /admin,
sold with Razorpay and delivered as private signed download links.

## Stack

- Vite single-page app (plain JavaScript, no framework). `npm run dev` for local work. (three.js and the grain-sparks script were removed 24 Oct 2026: unused.)
- Hosting (moved from Vercel 23 Oct 2026): Cloudflare Pages, free plan (Vercel's free plan forbids business sites).
  Build `npm run build` (= `vite build` + `scripts/build-pages.js`), output `dist`. Production branch: `main`
  (Settings → Build → Branch control); pushes to any other branch only make Preview builds.
- Pages: `scripts/build-pages.js` writes one HTML file per fixed page (`editions.html`, `legal/<slug>.html` ...) with
  that page's title, description and share picture from `src/data/seo.js`, plus `404.html` (the `<!-- seo -->` markers
  stay in). Cloudflare answers unknown addresses with a real 404. A NEW fixed route in `parseRoute()`
  (tamyiz-unified-app.js) must also be added to `allPages()` in seo.js, or it 404s when opened directly.
- E-book pages `/edition/<slug>` and `/sitemap.xml` are made live by Pages Functions (`functions/edition/[slug].js`,
  `functions/sitemap.xml.js`) from the catalogue, so each e-book's cover is its share preview. Default share picture: `public/og/tamyiz.jpg`.
- Canonical domain is centralized in `src/data/site-config.js` (`SITE_URL` / `SITE_HOST`) and `server/site.js` (`getSiteUrl(env)` / `getSiteHost(env)` reading optional `env.SITE_URL`, defaulting to `https://tamyiz.pages.dev`).
- `/admin` (`src/scripts/pages/admin-page.js`) is dynamically imported only when visiting `/admin` in `tamyiz-unified-app.js` and uses non-blocking toast notifications (`notify()`) and confirmation dialogs (`confirmAction()`).
- Server code: one Pages Function for all of `/api/*` (`functions/api/[[path]].js` → `server/router.js`). The Vite dev
  server runs the same router (`vite.config.js`), so local and live behave the same.

## E-books and /admin (24 Oct 2026)

- Every e-book is added on `/admin` (`src/scripts/pages/admin-page.js` + `src/styles/admin.css`, lazy-loaded via `admin.html` / `/admin`): title,
  one-line summary, price, pages, description, chapters, cover (shrunk to 1200 px in the browser), PDF (max 25 MB).
- Small covers: /admin also makes a 720 px `thumb:<id>` (served at `/api/cover/<id>?s=sm`); cards and the bag use
  `product.thumb` (falls back to the full cover). Extra-small (27 Nov 2026): /admin also makes a 240 px wide `xs:<id>`
  (`?s=xs`, falls back to sm, then full; `product.thumbXs`, null when missing); cards use
  `srcset="xs 240w, sm 480w" sizes="(max-width: 1023px) 124px, 180px"` (home-page.js `cardSrcset`), and the /editions
  function's preload matches. Opening /admin makes the xs cover for books that lack one (`backfillSmallCovers()`,
  2 KV writes per book, once). Same upload route as thumbs: `POST /api/admin/products/<id>/thumb` with `xs`.
  Open issue (27 Nov 2026): on live, opening /admin did NOT make the xs covers although it worked in a local test
  (wrangler pages dev, real login) and the server route is correct; the live server log showed no /admin requests from
  that visit, so the cause is on the browser side and is unknown. The 9 existing xs covers were made from the live
  covers (sips -Z 360, quality 80) and stored with `wrangler kv key put --remote` (namespace tamyiz-store), plus
  xsType/xsAt on each book (list backed up in .backups/products-before-xs-2026-11-27.json). New covers uploaded on
  /admin include xs through the save form; check one after the next upload.
- Storage: Cloudflare KV, binding `TAMYIZ_STORE` (free; 1 GB, 25 MiB per value, 1,000 writes/day). Keys: `products`
  (JSON list), `cover:<id>`, `file:<id>`. See `server/catalog.js`. Locally: `.local-store/` (`server/dev-kv.js`).
- Status per e-book: `draft` (admin only) · `soon` (shop, "Pre-order on WhatsApp") · `on-sale` (buyable; needs the PDF).
  The payment server sells only `on-sale` books (409 otherwise), so the page can't be tampered into selling others.
- The shop loads `/api/products` before drawing (preloaded in index.html); `src/data/products.js` is filled in place.
  Text from /admin is HTML-escaped by the server (`publicProduct`) because the shop draws with innerHTML; seo.js and the
  WhatsApp pre-order message unescape it. The admin page itself only uses textContent.
- Admin login: Cloudflare secret `TAMYIZ_ADMIN_PASSWORD` (or `ADMIN_PASSWORD`; 12+ chars) → signed cookie (HttpOnly, Secure, SameSite=Strict,
  Path=/api/admin, 12 h). 10 wrong passwords per IP → 15 min lock. Changes also need header `X-Tamyiz-Admin: 1`.
- Downloads: after a verified payment, `/api/download/<id>?p=<payment>&e=<expiry>&s=<HMAC>` (1 year), signed with
  `DOWNLOAD_SECRET` or `RAZORPAY_KEY_SECRET`. The PDF is never at a public address. A paid order is delivered even if
  the book is switched off later; deleting a book breaks its links (admin warns).
- Settings (Cloudflare: project → Settings → Variables and secrets; locally `.dev.vars` for wrangler or `.env` for Vite,
  both git-ignored): `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` (secret), `BREVO_API_KEY` (secret, receipt emails; used first),
  `RAZORPAY_WEBHOOK_SECRET` (secret, verifies Razorpay's webhook), `CF_API_TOKEN` / `CF_ACCOUNT_ID` / `CF_SITE_TAG` (visitor stats), `RESEND_API_KEY` (secret, alternative receipts, needs own domain), `RECEIPT_FROM` (optional sender; default tamyiz.co@gmail.com, must be verified in Brevo), `DOWNLOAD_SECRET` (optional), `TAMYIZ_SANDBOX` (never in production).
- Deploys stop silently if Cloudflare loses access to this repo (yellow "disconnected" banner in the Pages project).
  Fix: GitHub → Settings → Applications → Cloudflare Workers and Pages → Configure → Repository access must list
  BOTH tamyiz and eternal-polyclinic → Save. (Happened 23 Oct 2026.)
- Visitor stats (25 Oct 2026): Cloudflare Web Analytics is on (Pages project → Metrics → Web Analytics; cookieless, counts
  only, no personal data). Its script needs the CSP to allow `https://static.cloudflareinsights.com` (script-src) and
  `https://cloudflareinsights.com` (connect-src) in both places; until 23 Nov 2026 the CSP blocked it, so visits were not
  being recorded. The privacy policy (/legal/privacy, section 03) says so; keep it in step if analytics changes.
  /admin shows a Visitors card (visits, page views, per day, sources, pages, countries, devices; Today/7/30 days) from
  `GET /api/admin/stats` (`server/stats.js`, admin login required), which asks Cloudflare's GraphQL API using the secret
  `CF_API_TOKEN` (Account Analytics: Read only). Account id and site tag are in stats.js (identifiers, not secrets).
- Tests: `npm test` (node test runner, `tests/`: payments, downloads, admin). Run before every push. `npm run cf:dev` runs the built site on
  Cloudflare's runtime locally (wrangler, with a local KV store; set ADMIN_PASSWORD/TAMYIZ_SANDBOX in .dev.vars).

## Added on 2 Nov 2026 (read from the code and git history)

About ten commits landed on 2 Nov. Everything below is in `server/` (routes in `server/router.js`) unless noted.

- Orders and webhook: orders are saved (`orders:index`, `order:<id>`); Razorpay webhook at `/api/webhook/razorpay`
  (also `/api/razorpay-webhook`, signature checked with `RAZORPAY_WEBHOOK_SECRET`); a payment already fulfilled is not
  fulfilled twice (idempotency); order creation is rate-limited.
- Downloads: each paid link allows `MAX_DOWNLOADS` = 10 downloads, then asks the buyer to message on WhatsApp with
  the payment ID. Digital books are limited to one copy per order.
- Admin: one unified dashboard on /admin (orders, analytics, coupons, gift orders, announcement banner, leads,
  reviews, abandoned bags). Logging out revokes the session on the server, not just in the browser.
- Coupons, gifts and banner: dynamic coupons (`store:coupons`), gift orders, link re-send, and a site announcement
  banner (`store:announcement`, public `GET /api/announcement`).
- Free Chapter 1 sample (`/api/sample`, `sample.js`): lead capture, an on-page reader, a welcome email, and a leads manager
  on /admin. Limit: 10 requests per IP per 15 min.
- Download recovery portal (`/api/recover-downloads`, `recovery.js`): a buyer enters their email to get links again
  (masked email shown). Limit: 8 per IP per 15 min.
- Reader reviews (`/api/reviews`, `reviews.js`): every new review is saved as `pending`; only reviews approved on
  /admin are shown (`store:reviews:approved`). `verifiedBuyer` is only a label, found by searching the latest 100 orders
  for the same email and book; anyone can still submit a review. The honesty rule below still applies: approve real
  reviews only. Book structured data (Google Book schema, with aggregate reviews) was added on 2 Nov in the SEO commit.
- Abandoned bag recovery (`/api/abandoned-cart`, `abandoned.js`): captures the email at checkout, a funnel view on
  /admin, and a 1-click restore of the bag. Limit: 20 per IP per 15 min.
- Security headers: `public/_headers` and `server/security-headers.js` set X-Frame-Options DENY, nosniff,
  Referrer-Policy, Permissions-Policy and a Content-Security-Policy (`script-src 'self' https://checkout.razorpay.com`,
  without `'unsafe-inline'`). Dev dependencies were patched ("0 vulnerabilities"); re-run `npm audit` after any install.
- Rate limits use in-memory per-isolate `WeakMap` buckets (`checkRateLimit()` in `server/payments.js` and
  `securityBuckets` in `server/admin.js`, plus a global 180 req/min `/api/*` burst guard in `server/router.js`) and
  spend 0 KV writes, so floods cannot exhaust KV's 1,000-writes/day free-plan cap or break orders/uploads.
  (Zone-level Cloudflare WAF rate limiting requires moving to a custom domain zone rather than `tamyiz.pages.dev`.)

## Selling

Coming soon = "COMING SOON" badge, "Pre-order on WhatsApp" button (product filled in), no Buy Now, no Bag/Checkout
in the header unless some book is on sale, product schema PreOrder. To sell a book: upload its PDF on /admin and set
"On sale". Payments also need Razorpay keys in Cloudflare.
Delivery: the download shows on screen (main delivery) AND a receipt email with the same links is sent via Brevo
(working since 25 Oct 2026: first real test receipt landed in Gmail Inbox). Lost files are re-sent by hand on WhatsApp.
The after-payment screen claims the email only when Brevo accepted it (`receiptEmailed`).

## Razorpay activation (started 24 Oct 2026)

Status 24 Oct 2026: account activated (KYC complete); website https://tamyiz.pages.dev/ approved. Test purchase passed
(test card → "Payment received" → PDF downloaded). LIVE keys now in Cloudflare (`RAZORPAY_KEY_ID` Text,
`RAZORPAY_KEY_SECRET` Secret, Production): an "On sale" book takes real money. Razorpay customer support details:
tamyiz.co@gmail.com, +91 95417 22379, contact link /legal/contact.
Test mode tips: the UPI tab only shows a QR (real apps can't pay it); use test card 5104 0600 0000 0008, any CVV/future
expiry, OTP of 4+ digits. Payment method is chosen in Razorpay's window; checkout has no method picker of its own.
If test keys are ever put back, an on-sale book can be "bought" with Razorpay's public test card: keep books
"Coming soon" during any test-key period.

Razorpay checks the site for these pages; give them these addresses:
About `/atelier` · Contact `/legal/contact` · Pricing `/editions` · Terms `/legal/terms` · Privacy `/legal/privacy` ·
Refunds `/legal/license` (titled "Refund, Cancellation & License Policy") · Shipping `/legal/delivery-protocol`
(titled "Shipping & Delivery Policy"; Razorpay asks for a shipping policy even for digital goods). Keep them live and named like this.
Razorpay also asks for a sample invoice: a sample receipt PDF can be made from `server/payments.js`'s receipt layout.
The contact form has no mail server: it opens WhatsApp with the message filled in. Never fake a "message received".

## Honesty rules (decided by Sahil and Basit, 24 Oct 2026)

- No struck-through "was" prices, "SAVE x%", "BESTSELLER", star ratings or review counts until they are real.
  Reviews now exist: only approve real ones from real readers, never write or buy any. Automatic bundle discounts must
  be shown as what they are (a discount for buying 2+ books), never as a fake "was" price.
- It is a "Receipt", never a "Tax invoice" (that needs GST registration).
- Nothing is sent on WhatsApp automatically; never claim it. Page counts stay "planned" until the book exists.
- Sopore/Kashmir only in legal contact details and receipts, not in brand copy (TAMYIZ is a global brand).

## Design (redesign 24 Oct 2026, approved by Sahil)

- Black and white. The only colour is the logo's red grain (and book covers further down the page). The old red accent
  variables (`--color-red`, `--color-red-ink`...) now map to black/white in the "REDESIGN 24 Oct 2026" block at the end
  of tamyiz-unified.css; new rules go in that block. Success states (paid, toast) keep their green.
- Logo: `public/assets/brand/tamyiz-dome-sm.webp` (Sahil's red emblem, cropped so the dome is centred, 240 px, 8 KB) +
  `tamyiz-wordmark.svg`, in the header on every page (phones: icon-only menu/bag so it fits).
- Home hero (24 Oct 2026, approved): headline "Learn to tell the difference." (what *Tamyiz* means), the existing
  lede, two buttons, and a proof line counted from the catalogue (`heroProof()`: e-book count, total pages only when
  every book has a page count). Right side: an "About us" card with both founders. It is deliberately NOT tied to
  any product, so it stays right whatever TAMYIZ sells next. Portraits: `founders/<name>-portrait.webp`, cropped so
  both faces are the same size with the eyes on the same line (42% down, 4:5, greyscale); redo both together if a
  photo changes. No logo or book covers in the hero (Sahil's calls).
- About page `/atelier` (24 Oct 2026): plain words ("About us", why we started, what the name means, founders, contact).
  No "atelier/architects/studio/concierge/editions/protocol" wording anywhere visible; the old studio photo is gone
  (it wasn't theirs). Nav (25 Nov 2026): Home · E-books · How we write (→ /philosophy) · About us (→ /atelier). Footer: Pages · Shop ·
  Help and policies. The home page's old "Who makes TAMYIZ" section was removed (the hero card covers it).
  Keep URLs and the legal page titles as they are (Razorpay has them on file).
- Headings are sentence case everywhere; page banners are light like the About intro (CSS "Calm type everywhere" block).
- Frosted glass (`.tmz-glass`): the header only for now.
- Hidden menu/bag drawers are `visibility: hidden` with no shadow until opened (their shadows used to leak onto the page edges).

- Start-up: index.html holds a placeholder (logo + loading bar) so slow connections never see a white page; the app
  replaces it once /api/products answers. If that fails, home and /editions say "Couldn't load the e-books" with a
  Try again button (`loadState.failed`, `retryProducts()`), never "first e-books on the way".
- Browser storage can be blocked: every localStorage call must be in try/catch (a throw once stopped checkout).
- Fonts: Inter + Space Grotesk only (Syne dropped; the footer wordmark is the SVG).
- Smoothness (24 Oct 2026): no backdrop-filter on full-screen overlays (menu, bag, pop-ups) or on cards: it made
  phones stutter (100 ms frames). Only the header keeps a glass blur (lighter on touch screens). Never use
  `transition: all`; list the properties (opacity, transform, colours...).

## Redesign 14 Nov 2026: "paper and hairlines" (approved by Sahil and pushed to `main` on 14 Nov 2026)

Look taken from a reference Sahil picked (Zajno's Zettafleet shot on Dribbble), redrawn for TAMYIZ: light paper
background, thin lines, square corners, small `[ BRACKETED ]` labels (`.tmz-label`), corner brackets round the key
words of a headline (`.tmz-mark`), frames with crosshair corners (`.tmz-frame`). Still Inter + Space Grotesk.
Colour (Sahil's call, 14 Nov 2026): black, white and ONE accent, highlighter yellow `--tmz-yellow` (#FFD60A). This
replaces "black and white only" above. Yellow is only a background or fill behind black (the highlighted headline
words, the one thing that matters in each drawing, button and icon hovers, the progress line, small squares, bold
footer links). Never yellow text on a light background (unreadable). The logo's red and the covers stay as they are. All of it is in the "REDESIGN 14 Nov 2026" block at the end of tamyiz-unified.css (new rules
go there; its phone rules are at the end of that block).

- (Superseded by "Calm pass 25 Nov 2026" below.) Home, top to bottom: hero (meaning line, headline "Learn to tell ⌜the difference.⌟", lede + two buttons on the
  right, a line drawing of loose pages passing through a lens into one tidy stack, proof line) → "About us" panel
  with both founders (moved out of the hero; same portraits, quotes and links) → promise strip (now light) → latest
  e-books → "How we write" → "Read it anywhere" → closing line (wording depends on `anyAvailable()`) → footer with
  the wordmark very large. This replaces the 24 Oct hero layout above; the hero is still not tied to any product
  and still has no logo or book covers in it.
- `src/scripts/illustrations.js`: the line drawings, made in code (no image files). Original drawings; do not copy
  the reference's artwork.
- (Mouse dot grid, leaning covers, count-up and the pinned section were removed 25 Nov 2026, see "Calm pass".) `src/scripts/motion.js` (started from `startApp()` in tamyiz-unified-app.js): scroll reveals, drawings that draw
  themselves, the dot grid behind the hero (reacts to the mouse), numbers that count up, book covers that lean
  toward the mouse, the yellow progress line at the top, and the pinned "How we write" section (on screens at least
  1024 x 640 it stays put and steps 01 → 03 as you scroll; otherwise three plain cards).
  Rules: it is decoration only (the page must work if it fails); nothing is hidden unless it has run (`html.mo`);
  "reduce motion" turns all of it off; animate only opacity, transform and line drawing; the app redraws pages
  with innerHTML, so `--mo-t` (time since the page was opened) keeps a redraw from replaying the arrival animation.
- Smoothness (measured 14 Nov 2026, home page, processor slowed 4x on a laptop size and 6x on a phone size): the
  first version ran at 27-29 frames a second while scrolling (the live site: 60). Three things caused it: a canvas
  that redrew every dot on every frame, SVG animations that looped forever, and the frosted (blurred) header now
  that it really sticks. Fixed: 60 frames a second while scrolling, 53-57 during the opening drawing. Rules that
  keep it there: NOTHING loops forever (animations run once, or only while the visitor scrolls or moves the mouse);
  no `backdrop-filter` and no `mask-image` over moving content; the header is solid paper, not glass (this replaces
  "frosted glass: the header only" above); the hero's dot grid is a still CSS background and the canvas only draws
  the few dots near the mouse while it moves. Re-measure with the same method before adding any new animation.
- Sticky header fix: `body` and `#app` had `overflow-x: hidden`, which silently stopped `position: sticky` (the
  header scrolled away). They are now `overflow-x: clip`. Do not put `overflow: hidden/auto` on an ancestor of the
  header or of `.tmz-steps-pin`.
- Checked 14 Nov 2026 (local): `npm test` 77 of 77 at the time (86 of 86 after the second pass below), `npm audit` 0, axe 0 violations on home, /editions, an e-book
  page, /atelier, /philosophy, a policy page, /checkout, /downloads, and /films (laptop and phone).
  Lighthouse mobile, local build, median of 5 runs: home performance 92 (the 24 Oct design scored 94 on the same
  machine), /editions 92, an e-book page 94; accessibility, best practices and SEO 100 on all three; CLS 0 to 0.06.
- Phones and touch screens get a lighter version on purpose: each drawing fades up as one piece (no line-by-line
  drawing), numbers do not count up, and nothing follows the finger. Line-by-line drawing is for screens 900px and
  wider with a mouse. Do not read `window.innerWidth`, `scrollHeight` or `getBoundingClientRect()` in code that runs
  on every redraw: it forces the whole page to be laid out early (this cost about 50 ms on a slow phone).

## Phone layout and shared content (24 Oct 2026)

- Phones (<640px): one spacing scale in the "PHONES (up to 639px)" blocks at the end of tamyiz-unified.css: sections
  40px top/bottom, promise strip 2x2, product cards = cover left + details right + buttons below (the cover badge is
  hidden there; `.tamyiz-card-status` shows "Coming soon" instead). Add phone rules there, not scattered.
- Covers are portrait 2:3 everywhere (cards, product page, bag thumbnail). From 640px up, cards show the cover as a book on a
  fixed-height light panel (250–330px) so a whole card fits on one screen; don't go back to full-width covers (~800px tall). The product page reserves the cover's space
  (no layout shift: keep CLS < 0.1).
- "How we write" and "Read it anywhere" live once in `src/scripts/pages/sections.js` (home + /philosophy). FAQ in
  `src/data/content.js`. Everything describes PDF e-books only: no Notion/Figma/EPUB, no "lifetime updates", nothing
  "sent on WhatsApp".

## Quality baseline (24 Oct 2026, local build, rechecked after the phone pass)

axe: 0 violations on every page incl. /admin, phone and desktop. Lighthouse mobile: performance 91–99, accessibility 100,
SEO 100, best practices 100. Touch screens get 44px tap areas (`@media (pointer: coarse)` block at the end of
tamyiz-unified.css). Don't ship below this.

## Payment rules (security; do not loosen)

1. The server decides the payment mode. Never trust a `mode`, price or item list sent by the browser.
2. With Razorpay keys set: unlock only after the HMAC signature matches (Web Crypto, constant-time compare) AND
   Razorpay's API confirms the payment belongs to that order, is authorized/captured, and covers the order amount.
3. What gets unlocked is read back from the Razorpay order notes written at creation (`itemsToNotes`/`notesToItems`).
4. Prices come from the catalogue in KV (set on /admin), read by the server at order time. The bag refreshes every
   item's price from the catalogue on load (`store.pruneUnavailable`), so it always shows what will be charged.
   Promo codes: coupons live dynamically in KV (`store:coupons`, managed on /admin). `VALID_COUPONS` in
   `server/payments.js` is empty (the old hard-coded `SAMPLE10` code was removed).
   Automatic volume discount: 2 books = 20% off, 3+ books = 25% off (`calculateOrderTotal`), applied before any coupon.
5. The sandbox simulator (free unlock, for testing) runs only when `TAMYIZ_SANDBOX=true`. Never set it in production.
   Without keys and without sandbox, checkout returns a polite 503 pointing buyers to WhatsApp.
6. Never commit keys. The repo is public.

## Open issues (24 Oct 2026 notes, plus 2 Nov 2026 to-dos)

- Cloudflare setup 24 Oct 2026: KV namespace `tamyiz-store` bound as `TAMYIZ_STORE` (Production). The first names were
  saved with a trailing dot ("TAMYIZ_STORE.") and didn't work; names must match exactly. The dashboard then refused
  "ADMIN_PASSWORD" as already existing while not listing it, so the password secret is `TAMYIZ_ADMIN_PASSWORD`.
  Bindings and secrets only apply after a new deployment.
- Receipt emails: WORKING since 25 Oct 2026 (Brevo, sender tamyiz.co@gmail.com, key `BREVO_API_KEY`). Test purchase
  25 Oct: receipt arrived in Inbox (Gmail shows the sender as tamyiz.co@…brevosend.com, normal for a Gmail sender).
  FAQ, delivery policy, checkout and legal contact block now mention the email receipt. Better later: own domain
  (Brevo or Resend) so the sender looks clean and spam risk drops. Buyers before 25 Oct 22:45 IST got no email.

2 Nov 2026 to-dos (status):
- ~~Tighten the CSP (drop `'unsafe-inline'` for scripts)~~ (Done 14 Nov 2026: inline event handlers removed, `'unsafe-inline'` dropped from `script-src`).
- ~~Protect `/api/*` and `/api/admin/*` rate limits so abuse doesn't spend KV writes.~~ (Done 14 Nov 2026: all `/api/*`
  and `/api/admin/*` rate limiters moved to in-memory `checkRateLimit` / `securityBuckets` + global `/api/*` burst
  guard, spending `0` KV writes; optional custom-domain zone WAF rules remain for when a custom domain is added.)
- ~~Decide whether the hard-coded `SAMPLE10` stays~~ (Removed 14 Nov 2026: `VALID_COUPONS = {}`).
- Checked 2 Nov 2026 on commit a9939a8: `npm test` 52 of 52 pass, `npm audit` 0 vulnerabilities. Re-run both after every change.

## Security and compliance audit (7 Nov 2026)

Fixed in branch `fix/pre-launch-audit` (tests: `tests/security.test.js`; `npm test` 66 of 66, `npm audit` 0):
- `/api/recover-downloads` never shows links on screen and answers the same whether or not a purchase exists; links go
  only to the email saved on the order. Phone lookups need the full 10 digits. No email provider = honest 503.
- `/api/verify-payment`: the "already fulfilled" shortcut runs only AFTER the Razorpay signature check (payment IDs are
  visible in download links, so they must never unlock buyer details or links on their own).
- `/api/reviews` (public) never returns reviewer emails; `averageRating` is null with no reviews. Reviews only for books
  in the shop. Book structured data has NO aggregateRating unless real review numbers are passed (never a made-up count).
  The product page shows stars only when approved reviews exist.
- `/api/sample` refuses drafts; leads no longer store IP address or device; one welcome email per address.
- Abandoned bags: id = hash of the whole email; item names/prices come from the catalogue; "emailed" only if Brevo accepted.
- Admin: logout needs a valid session; banner links must be http(s) or /path; CSV exports are formula-safe; the
  "Admin Portal" link is kept in the footer and mobile menu (`1cb67a6`).
- Coupons: the bag checks codes with `GET /api/coupon?code=` (dynamic /admin coupons only). Flat coupons can have `minOrder`.
- Security headers for Functions responses are added in `server/security-headers.js` (Cloudflare does NOT apply
  `public/_headers` to Functions). Keep the CSP in both places in step.
- Emails that used to be "fire and forget" are now awaited (Cloudflare can cancel unawaited work).
- CSS: `--color-border` and `--font-head` are now defined (they were missing: invisible input borders, wrong heading font).
  Phones/touch: footer links 44px tall. axe: 0 violations on all pages again.
- Privacy policy rewritten to match what is really collected; Contact page names a Grievance Officer (Consumer Protection
  (E-Commerce) Rules 2020 / DPDP Act): currently Sahil Naseer, 48 h acknowledgement, 1 month resolution.

Fixed in `main` on 8 Nov 2026 (`npm test` 72 of 72, `npm audit` 0):
- `/api/webhook/razorpay`: always fetches the authoritative order from Razorpay (`GET /v1/orders/{order_id}`), ignores
  buyer-controlled `payment.notes`, verifies `payment.amount === order.amount`, and requires `RAZORPAY_WEBHOOK_SECRET`
  (no fallback to `RAZORPAY_KEY_SECRET`).
- `/api/verify-payment`: uses the buyer email and phone stored on the Razorpay order rather than trusting browser input;
  uses a deterministic order reference (`TMZ-${payment_id}`) so `verify-payment` and the webhook never generate two
  different order numbers.
- KV write resilience: rate-limit and download counter writes are wrapped in `try/catch` (with in-memory isolate fallback)
  so exhausting the daily 1,000 free KV writes never blocks checkout or paid PDF downloads; missing PDF files do not
  increment the download counter; `/api/coupon` is rate-limited.
- Order recovery scaling: orders are additionally indexed per customer (`buyer-orders:email:<email>`,
  `buyer-orders:phone:<digits>`) so buyers can always recover downloads even after `orders:index` rotates past 500 orders.
- `/admin` login protection: wrong passwords use zero KV writes (in-memory rate-limit bucket) and support stateless
  HMAC-signed 6-digit Email OTP 2FA via Brevo when `ADMIN_OTP_EMAIL` is set.

Hardened 14 Nov 2026:
- Removed hard-coded `SAMPLE10` promo code across server, emails, admin copy, and tests (only dynamic `/admin` coupons remain).
- Added Razorpay `refund.processed` webhook handling in `server/payments.js` (idempotent refund recording, download
  and recovery revocation on full refund, net revenue in `/api/admin/overview`, refund status badges on `/admin`).
- Removed all inline HTML `on*=` event handlers across `src/scripts/` via delegated listeners and dropped
  `'unsafe-inline'` from CSP `script-src` in `server/security-headers.js` and `public/_headers`.
- Added `<h2 class="sr-only">All films</h2>` to `.tmz-films-grid` on `/films`, removed unused `.tmz-footer-wordmark`
  CSS and legacy placeholder/copy leftovers.

Still open (optional future improvements when moving to a custom domain): own email domain (SPF/DKIM/DMARC),
and Cloudflare zone WAF rate-limiting rules for `/api/*` across isolates (in-isolate `/api/*` burst + endpoint
limiters are active with 0 KV writes).

## Audit and polish, second pass (14 Nov 2026, afternoon)

Security (tests in `tests/security.test.js`; `npm test` 91 of 91, `npm audit` 0):
- Admin 2FA could be bypassed by anyone who knew the password: the session cookie and the OTP challenge were both
  signed with the password itself, so the emailed code could be worked out offline (about 20 seconds) and a cookie
  could be forged without logging in. Both are now signed with a key derived from a server-only secret plus the
  password (`signingKey()` in `server/admin.js`). `ADMIN_SESSION_SECRET` is configured in Cloudflare Pages (`tamyiz`,
  production). Adding or changing it logs every admin out once. Never sign with the password alone again.
- Download links: `DOWNLOAD_SECRET` is configured in Cloudflare Pages (`tamyiz`, production); new links are signed with
  `DOWNLOAD_SECRET`, while links signed earlier with `RAZORPAY_KEY_SECRET` are still accepted (`downloadSecrets()` in
  `server/payments.js`), so existing buyer links keep working.
- CSP: `images.unsplash.com` removed (unused), `form-action 'self'` added (both places).
- /admin overview says "Latest 500 orders only" once `orders:index` is full (totals only cover those 500).
- Unused `@fontsource-variable/syne` dependency removed.
- Rate limits: all `/api/*` and `/api/admin/*` limiters (`api-burst`, `coupon-rate`, `sample-rate`, `recover-rate`,
  `recover-email`, `review-rate`, `abandoned-rate`, `order-rate`, `login`/`otp`) now run in-memory (`checkRateLimit` /
  `securityBuckets`) with 0 KV writes. KV backup snapshot saved locally in `.backups/tamyiz-kv-backup-2026-11-14.json`
  (plus `.backups/blobs/`, git-ignored; 15 JSON/text keys + 27 binary blobs). Still optional once a custom domain
  zone exists: cross-isolate Cloudflare WAF rate-limit rules and scheduled automated KV backups.

Design and motion (all in the "POLISH 14 Nov 2026 (second pass)" block at the end of tamyiz-unified.css):
- Book page: cover sits in a light 2:3 frame (no black bars), the E-BOOK tag is a yellow square tag top-left (it was
  clipped), `[ E-BOOKS ]` label, yellow "Instant download" tag, square card. Buy now = solid (main action),
  Add to bag = outline.
- 404, empty bag, receipt and policy pop-up use `.tmz-btn` (the old pill buttons `tamyiz-hero-btn-*` are no longer used).
- "About us" panel on home is two columns from 700 px (it used to stack and leave half the screen empty up to 1099 px).
- /downloads: square corners and a `[ LOST YOUR FILE? ]` label.
- Motion, all one-shot: the clicked cover glides to the book page (View Transitions, `navigateTo()`; plain swap where
  unsupported or with "reduce motion"); the bag count bumps when something is added; a drawing on 404 (`lostArt`)
  and after payment (`stepArt[2]`). Measured with the processor slowed 4x: 60 frames a second scrolling home and a
  book page.

## AI chat assistant "Vee" (16 Nov 2026)

- The chat widget's source lives in the separate repo `sahil-naseer/khala-ai-agents` (`public/widget.js`), which also
  runs the chat API (`https://khala-ai-agents.pages.dev/api/*`, Gemini). Cloudflare stopped deploying that repo's pushes
  (16 Nov 2026), so Tamyiz serves its own COPY of the widget at `public/vee/widget.js`, loaded in index.html with
  `data-api-base="https://khala-ai-agents.pages.dev"`. After changing the widget in khala-ai-agents, copy it here and bump
  `?v=` in index.html. CSP: `connect-src` must keep `https://khala-ai-agents.pages.dev` (both places); `script-src` does NOT list it
  (removed 23 Nov 2026: the widget is served from our own `/vee/widget.js`, so no script needs to come from that site).
- Vee: black oval with a screen face, two eyes, two small arms; launcher and chat-header avatar. One-shot gestures
  (wave, think, happy hop, point, shrug), eyes close after 30 s idle. When an answer links a page of the site and that
  link is visible, a second Vee glides to it, highlights it yellow and points, then returns. Reduced motion: no movement.
- Tour guide (16 Nov 2026): the stops are the JSON in `<script type="application/json" id="vee-tour">` in index.html
  (`target` = CSS selector or "launcher", `text`, `gesture`: hello, point, read, love, bye, nod, done, shrug). Stops whose
  target is hidden are skipped. The "New here? Show me" pop-up is OFF since 25 Nov 2026 (`data-tour-no-offer` on the
  script tag; our copy of widget.js maps it to the `tour-no-offer` attribute: re-apply that line if the widget is
  copied again from khala-ai-agents). The tour still starts from the chat chip "Give me a
  tour", or by typing "tour"; on other pages it opens `/?tour=1`. Keep the words true (honesty rules): if prices,
  discounts or the sample change, update the tour text too.

## Calm pass 25 Nov 2026 (asked for by Sahil: modern, minimal, animation only where it helps)

Rule: one message and one main action per screen, fewer boxes, one accent (yellow), calm motion. Styles are in the
"CALM 25 Nov 2026" block at the end of tamyiz-unified.css (new rules go there; phone rules at its end).
- Home is four bands: hero → About us (founders, one link) → all e-books → closing line (one button). Keep it lean:
  "How we write", "Read it anywhere" and the FAQ live only on /philosophy; the promise strip is gone.
  Old links `/#philosophy`, `/#format-guide`, `/#formats` are forwarded to /philosophy in `parseRoute()`.
  All e-books on home (26 Nov 2026, Sahil: "showcase all the books not three"): the band shows every book, newest first
  ("All e-books", link "Search and sort" → /editions). Covers from the 4th card on load only when scrolled within 600px
  (`watchDeferredCovers()` in home-page.js): native lazy loading fetched all 9 at once and cost Lighthouse a point.
  Phones show the cards 2 per row (cover on top), not "cover left" as the 24 Oct phone notes say.
- Home start-up (26 Nov 2026; live Lighthouse was 94, LCP flipping between ~2.2 s and ~3 s). Home's first screen is
  now plain HTML in `dist/index.html`: `scripts/build-pages.js` runs `prerenderHomeHtml()` (tamyiz-unified-app.js) in
  Node, i.e. the app's own shell + `renderHomePage()` in the "list still loading" state, and writes it into #app with
  `<html class="mo pre">`. It paints before any script, so LCP no longer depends on scripts, fonts or Cloudflare's
  auto-injected analytics beacon (its report to cloudflareinsights.com was what made live runs slow). On start the app
  keeps that page (`keepPrerendered`: `renderShell({ keepMain: true })`, no redraw of <main>); when /api/products
  arrives (fetched just after the first paint on home; home's HTML has no preload for it), `refreshHomeInPlace()` swaps
  only the fact line, the e-books band and the closing line. The fact line is drawn invisibly at full length while
  loading (`.tmz-proof-wait`), the closing line is neutral while loading. `html.pre` keeps the hero's entrance on its
  own clock and skips the page-arrival fade; motion.js shows first-screen reveal targets at once on that first scan;
  the class goes when the visitor leaves home. Book pages (`functions/edition/[slug].js`) now take their shell from
  /editions, not /. index.html preloads Space Grotesk's latin-ext file (holds ₹). Anything that changes the shell or
  home's first draw flows into the build automatically, but must keep working in Node at import (no DOM at module
  load; the build sets `globalThis.__TAMYIZ_BUILD__`). Do not go back to a full redraw on home.
- Ready-made /editions and book pages (26 Nov 2026, same idea): `functions/editions.js` (new) and
  `functions/edition/[slug].js` draw the page with the live catalogue through `server/prerender.js`
  (`withReadyMadePage()` = `prerenderPageHtml()` + `<html class="mo pre">`, `<main data-pre="/path">`; stand-ins for
  window/document/localStorage in `server/ssr-env.js`). If drawing fails they send the plain page and the app draws it
  as before. The app keeps the page and, when the list arrives, only rebuilds the frame around it
  (`renderShell({ keepMain: true })`) and syncs wishlist hearts (`syncWishlistHearts()`). Addresses with a query
  string are drawn by the app as before. Covers: /editions loads the first two at once (the first preloaded by the
  function, high priority), the third natively, the rest only when scrolled near; book pages use the 480px cover on
  screens up to 1023px (`srcset`, same in the function's preload) and the related books' covers wait;
  `watchDeferredCovers()` starts only after the load event. All functions are one Worker, so the app's drawing code
  is bundled with /api (check `npx wrangler pages functions build` after big changes; local test:
  `wrangler pages dev dist --kv TAMYIZ_STORE` with a local `products` key).
- Vee widget (public/vee/widget.js, our copy) mounts after the load event when the browser is idle: mounting fetches
  its config from khala-ai-agents.pages.dev, which cost LCP. Re-apply that if widget.js is copied again.
- Hero: one column: meaning line, headline, the plain line "Short, practical e-books for beginners...", ONE black button
  (Browse the e-books) + a text link (How we write), one quiet fact line (`heroProof()`: count, authors, download), then
  the drawing. No canvas, no count-up, no boxes.
  Hero fix 26 Nov 2026 (Sahil: "Fix A, side by side"): from 1024px the words are on the left and the drawing on the
  right, so the whole hero fits the first screen on laptops (in one column the drawing fell below the fold and, at
  1280x720, never drew). Phones and tablets keep one column. The hero drawing starts on arrival (motion.js), not on
  scroll. The parallax was removed (it slid the drawing into the hero's clipped bottom edge).
- Header: Home · E-books · How we write · About us; the row shows from 900px and the Menu button only below that.
  Films is gone everywhere (see "Films removed" below). No public link to /admin anywhere (type the address).
  The footer trust strip was removed.
- Book cards: cover and title open the book; one button (Add to bag); the wishlist heart shows on hover (mouse screens).
  No "E-BOOK" badge or category label (every book is an e-book); "COMING SOON" still shows.
- Book page: no INSTANT DOWNLOAD tag, category label or "← All e-books" button (the breadcrumb does it); the price note
  is a plain line. On phones (<640px) the cover is small and title, price, Add to bag and Buy come before the free
  pages (CSS `order` with `display: contents` on the left column).
- About us: one WhatsApp button (the form); policy pages on phones: the five tabs are one swipeable row, current tab first.
- Hero dot grid back (27 Nov 2026, Sahil asked): the hero's mouse-following dots are back
  (`<canvas class="tmz-dots">` in home-page.js, `dotGrid()` in motion.js, the same code as 14 Nov: mouse screens only,
  draws only while the mouse moves, off under "reduce motion"). The hero's words line up with "About us" below it
  (Sahil's choice; same box as `.tmz-founders-inner`), its yellow highlight hangs 0.22em left so "the difference."
  starts under "Learn to tell", and on laptops (1024px+) it no longer fills a whole screen: it hugs its content with
  4.5rem above and below (the old minimum left ~140px of empty dotted band under the words at 1440x900). The header
  and other sections were not changed (an earlier version moved them to one shared edge; Sahil asked to undo that).
  All in the "HERO 27 Nov 2026" block at the very end of tamyiz-unified.css.
  Later the same day Sahil asked for the hero to use the full width: from 1024px it now uses the header's box
  (1360px + 1.5rem side padding), so its words start under the logo and the drawing ends at the Bag button.
  It is also exactly one screen tall there (`min-height: calc(100svh - 4rem)`, words and drawing centred; Sahil: "in
  length too"), which replaces the "hugs its content" height above. Below 1024px it still lines up with About us.
- Header 900–1023px (27 Nov 2026): the logo stays on the left there. It used to be centred below 1024px (the phone
  layout, with the Menu button on the left), but the menu links show from 900px, so it covered them. Phones (<900px)
  keep the centred logo; rule at the very end of tamyiz-unified.css.
- No half-visible animations (27 Nov 2026, Sahil): scroll fade-ins now start 160px BEFORE an element reaches the
  screen (`rootMargin: '0px 0px 160px 0px'` in motion.js), and line drawings outside the home hero appear complete
  (`is-drawn is-instant`) 120px before they scroll in. Before, they waited until well inside the screen, so cards and
  drawings were seen half-faded or half-drawn. Only the home hero's drawing still draws itself.
- Motion now: the hero's staggered entrance (CSS), the hero drawing drawing itself (on arrival), scroll fade-ins, the progress line, the cover glide
  to the book page, the bag bump. All off under "reduce motion"; nothing loops.
  Scroll fade-ins skip anything already on the first screen when the page opens (26 Nov 2026, `showNow()` in motion.js):
  Chrome counts a faded-in element as painted only when its fade ends, so the About us paragraph peeking in under the
  phone hero was the late Largest Contentful Paint (2.15 s → 1.07 s, throttled). Don't fade first-screen content.
- Checked 25 Nov 2026 (local build, live catalogue): `npm test` 91 of 91, axe 0 violations on home, /editions, a book
  page, /philosophy, /atelier, /downloads, /checkout, /films and policy pages at 375px. Home went from 8 screens tall
  (7 bands, 48 links/buttons) to about 4 (4 bands, 36).
- Stylesheet tidy (25 Nov 2026): 342 selectors whose classes appear nowhere in the code were removed (11,600 → 9,500
  lines; CSS 174 KB → 141 KB, gzip 30 → 25 KB). A map of the remaining layers is at the top of tamyiz-unified.css.
  Proven unchanged: every element's computed style (incl. ::before/::after) on 20 pages/states (all public pages,
  menu, bag, policy pop-up, sample open, sample pop-up, filled checkout, /admin login) at 1440px and 375px was
  identical before and after. `npm run css:unused` lists any new dead rules; `-- write` removes them. The redesign
  layers were NOT merged into one (that would change which rule wins); do that only with the same before/after check.
- Films removed (25 Nov 2026, Sahil: "we are not gonna add films for now"): no /films page (old links 301 to /editions via
  `public/_redirects`), no Films section on /admin (sections renumbered 01-11), no `/api/films` or `/api/admin/films`, no
  films in the backup, `server/films.js` and its tests deleted. Book preview videos are NOT films and stay: the optional
  video link per e-book on /admin, checked by `server/video-source.js`, played in `components/video-modal.js`. To bring
  Films back, restore it from git history (commit before this change) rather than writing it again.
- Layers merged (25 Nov 2026): 368 declarations that a later layer always overrode (same selector, same property, same or
  no @media, not weaker !important) were removed with `npm run css:overridden -- write` (9,000 → 8,450 lines; CSS
  133 KB → 124 KB). Fallbacks (a property set twice in one rule, dvh units, vendor prefixes) are kept on purpose.
  Proven unchanged the same way as above, at 1440px, 677px and 375px: 60 of 60 page/state checks identical.
  Keep running both checks (`css:unused`, `css:overridden`) after big style changes.
- Book page on tablets (up to 1023px) now also shows a smaller cover and then title, price and Buy first (it was the
  phone-only rule; at 768px the big cover used to fill the whole first screen).
- About us: each founder's links are one quiet grey line (no arrows; screen readers hear "Basit Majeed on Instagram").
- Lighthouse mobile on the LIVE site after all of the above (25 Nov 2026): home perf 97, /editions 91, a book page 95,
  /atelier 95, /philosophy 96; accessibility, best practices and SEO 100 on all five; layout shift 0 everywhere.
  (Home was 92 on 14 Nov.) Don't ship below this.

## Security audit (10 Dec 2026, branch `fix/site-audit-dec10`)

- `npm audit` found 3 high (dev-only): `ws` < 8.23 (pong DoS, GHSA-37g9-w4hg-h9qr) via `wrangler` → `miniflare`.
  Fixed with `npm audit fix` (wrangler 4.172.1, ws 8.23.1): `npm audit` 0, `npm test` 91 of 91, build and
  `wrangler pages functions build` OK. npm now holds back install scripts (workerd, fsevents): run
  `npm install-scripts approve workerd` if `npm run cf:dev` fails locally.
- Live checks passed on https://tamyiz.pages.dev: security headers and CSP (no `'unsafe-inline'` scripts), HSTS; /api
  responses sandboxed with CORP; no CORS for other sites; `/.env`, `/.dev.vars`, `/.git/config` 404; every
  `/api/admin/*` route 401 without login (also POST); forged download link 403; forged payment signature refused.
  Cloudflare secrets present: TAMYIZ_ADMIN_PASSWORD, ADMIN_SESSION_SECRET, ADMIN_OTP_EMAIL (2FA on), DOWNLOAD_SECRET,
  RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET, BREVO_API_KEY, CF_API_TOKEN. Razorpay keys take priority over sandbox.
- The "secret entrances" to /admin (`17e3cff`: Alt-click logo, Ctrl/Alt+Shift+A, triple-tap footer) only open the
  login page; they are convenience, not protection. Security stays server-side (password + email code).
- Still open (unchanged): Cloudflare WAF rate-limit rules and own email domain (SPF/DKIM/DMARC) need a custom domain.
- Stale coupon price bug (10 Dec 2026, reported by Sahil with a screenshot: a ₹432 book showed "Discount −₹389,
  Total ₹43"). Cause: a 90% coupon saved in the browser (`tamyiz_coupon_v1`) was never checked again after it was
  deleted on /admin (live `store:coupons` was empty), so the bag kept showing it; the server ignored it and would have
  charged ₹432 in Razorpay's window. Fix: `store.revalidateCoupon()` asks `GET /api/coupon` again whenever the e-books
  load (drops a 404 coupon with a toast, updates changed values, keeps it on network errors/429), and
  `stopIfPriceChanged()` in tamyiz-unified-app.js stops both checkout flows before Razorpay opens when the server's
  `totalINR` differs from the screen, shows the real total, and lets a second try at that total go ahead. Tests:
  `tests/coupon-refresh.test.js` (`npm test` 94 of 94). Prices on home, /editions, a book page and checkout checked
  against the catalogue (bundle 2 books: 982 → 786 on screen and server).
- Full site check (10 Dec 2026, live, after the coupon fix): all 20 sitemap pages, every link, image and script load
  (no 404s except the intended /nope 404); no console errors; nothing wider than the screen at 375px or 1024px;
  Lighthouse mobile on 8 pages: accessibility, best practices and SEO 100 (checkout's SEO 69 is its intended noindex),
  performance 90–96, layout shift ≤ 0.03. Fixed the same day (tests in `tests/coupon-refresh.test.js`, 95 of 95):
  - Search matched inside words ("ai" found "said", "again": 9 of 10 books); it now matches from the start of a word.
  - Escape closed nothing (only the video pop-up); it now closes the pop-up, then the bag, then the phone menu.
  - Menu and Bag buttons now have `aria-expanded` + `aria-controls` (`setExpanded()`); bag remove buttons name the book.
  - The bag could hold one book twice under two variant labels (old saved bags) and show a "3+ books" discount the
    server would not give; `addToCart` and `pruneUnavailable` now keep one copy per product id, like the server.
  - Bag discount label now matches checkout ("Discount for 2 books (20%)"); the sample pop-up says "Free preview" and
    "read Chapter 1 ... right away, free" instead of "curriculum architecture".

## Phone polish (10 Dec 2026, Sahil: "make it better for mobile users")

All in the "PHONE POLISH 10 Dec 2026" block at the very end of tamyiz-unified.css (phones up to 639px; new phone
rules go there). Laptop and tablet layouts are unchanged.
- Book cards: no card box, covers fill a 4:5 panel (about 40% bigger), titles are always two lines tall so prices and
  buttons line up across a row, and the button says "Add to bag" (the price above it is not repeated on screen; it is
  still read aloud: `.tmz-card-btn-price` in `buyLabel(…, 'card')`).
- Book page: no box inside a box (text gets the full width), larger title and reading text, chapter numbers fit.
  Sticky buy bar (`.tmz-sticky-buy`, product-detail-page.js `wireStickyBuy()`, called after every book page draw):
  name, price and "Buy now" slide up from the bottom once the main buttons scroll off the top; it is `inert` while
  hidden, and the chat button moves up above it (`body.has-sticky-buy`).
- Checkout: the order summary comes before the form and the Pay button; items say "PDF e-book" (not the internal
  variant label "Standard").
- Chat button sits 12px from the corner on phones (styled from outside on `khala-support-widget`).
- Footer left as it is: its row height is the 44px touch-target baseline.
- Checked locally with the live catalogue and covers: `npm test` 95 of 95, build OK, Lighthouse (phone)
  accessibility and best practices 100 on home, /editions, a book page and /checkout.

## Desktop polish (10 Dec 2026, Sahil: "make the desktop version better too")

In the "DESKTOP POLISH 10 Dec 2026" block at the very end of tamyiz-unified.css (1024px+ unless noted).
- Book page: the left column (cover + free sample) is `position: sticky` so it stays in view beside the long
  description (it used to leave ~1,400px of empty space). The cover is sized to the screen height
  (`calc((100svh - 17rem) * 2 / 3)` wide, max 30rem) so the column always fits; on screens under 640px tall it
  scrolls normally. Description 17px / 1.7 and chapter list ~15.5px (they were 14-15px).
- Home shows 4 books per row from 1280px (`xl:grid-cols-4`, like /editions): 10 books = 3 rows, not 4.
- Card buttons say "Add to bag" at every size now (the price shown above isn't repeated; `.tmz-card-btn-price` is
  visually hidden, still read aloud). Card titles 16px.
- Checkout headings in sentence case: "Order summary", "Total payable", "Apply code".
- Checked locally at 1440x900, 1280 and 1024x768 plus 375 (phones unchanged): `npm test` 95 of 95, build OK,
  Lighthouse desktop accessibility and best practices 100 on home, /editions, a book page and /checkout.
