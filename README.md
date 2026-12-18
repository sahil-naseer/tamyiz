<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/header-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset=".github/readme/header-light.svg" />
  <img src=".github/readme/header-light.svg" width="100%" alt="TAMYIZ: Short, practical e-books for beginners. Learn to tell the difference." />
</picture>

<p align="center">
  <a href="https://tamyiz.pages.dev"><img src="https://img.shields.io/badge/VISIT_THE_SHOP-tamyiz.pages.dev-FFD60A?style=for-the-badge&labelColor=111111" alt="Visit the shop: tamyiz.pages.dev" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Vite-111111?style=flat-square&logo=vite&logoColor=FFD60A" alt="Vite" />
  <img src="https://img.shields.io/badge/Plain_JavaScript-111111?style=flat-square&logo=javascript&logoColor=FFD60A" alt="Plain JavaScript" />
  <img src="https://img.shields.io/badge/Cloudflare_Pages-111111?style=flat-square&logo=cloudflare&logoColor=FFD60A" alt="Cloudflare Pages" />
  <img src="https://img.shields.io/badge/Razorpay-111111?style=flat-square&logo=razorpay&logoColor=FFD60A" alt="Razorpay" />
  <a href="tests"><img src="https://img.shields.io/badge/Tests-node%3Atest-FFD60A?style=flat-square&labelColor=111111" alt="Tests: node:test" /></a>
</p>

<p align="center">
  <a href="#-what-it-is-">What it is</a> ·
  <a href="#-features-">Features</a> ·
  <a href="#-how-a-purchase-works-">How it works</a> ·
  <a href="#-getting-started-">Getting started</a> ·
  <a href="#-security-">Security</a> ·
  <a href="#-founders-">Founders</a>
</p>

## [ What it is ]

> **Tamyiz** (تمييز): the ability to tell things apart. A good source from a fake one, a real message from a scam, a vague question from a clear one.

TAMYIZ™ is a small online shop for **short, practical PDF e-books for beginners**, written by two people. Every chapter ends with something you can do today. No filler, no jargon, and a PDF you can read on any device.

This repository is the whole shop: the pages, the payments, the delivery and the admin dashboard. It has no framework and only two runtime dependencies, both of them fonts.

## [ Features ]

<table>
  <tr>
    <td width="50%" valign="top">
      <h4>01 &nbsp;The shop</h4>
      Search, sorting, a bag, a wishlist and a page for every e-book, with its own share preview.
    </td>
    <td width="50%" valign="top">
      <h4>02 &nbsp;Payments</h4>
      Razorpay checkout. The server sets the price and checks every payment before it unlocks anything.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h4>03 &nbsp;Private downloads</h4>
      Signed, expiring links, shown on screen and emailed with the receipt. Lost them? Recover them by email.
    </td>
    <td valign="top">
      <h4>04 &nbsp;Admin dashboard</h4>
      Add e-books, covers and PDFs. See orders and visitors. Manage coupons, gifts, reviews and the site banner.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h4>05 &nbsp;Free sample</h4>
      Leave your email and read a free sample on the page, before you decide to buy.
    </td>
    <td valign="top">
      <h4>06 &nbsp;Real reviews only</h4>
      Every review waits for approval. Stars appear only when approved reviews exist.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h4>07 &nbsp;Coupons and bundles</h4>
      Coupons managed in the dashboard, plus an automatic 20% off two books and 25% off three or more.
    </td>
    <td valign="top">
      <h4>08 &nbsp;Vee, the chat assistant</h4>
      Answers questions, points at the right part of the page, and gives a tour when asked.
    </td>
  </tr>
</table>

## [ How a purchase works ]

```mermaid
%%{init: {"theme": "base", "themeVariables": {"primaryColor": "#F8F8F6", "primaryTextColor": "#111111", "primaryBorderColor": "#111111", "lineColor": "#8A8A85", "fontFamily": "Space Grotesk, Inter, sans-serif"}}}%%
flowchart TB
  A["Bag"] --> B["Server prices<br/>the order"]
  B --> C["Razorpay<br/>checkout"]
  C --> D["Signature and<br/>payment checked"]
  D --> E["Private download<br/>and emailed receipt"]
  classDef hot fill:#FFD60A,stroke:#111111,color:#111111
  class D hot
```

The browser never decides a price, a discount or what gets unlocked. A signed Razorpay webhook confirms the same payment separately, and a payment is never fulfilled twice.

## [ Tech stack ]

| Part | Built with |
| :-- | :-- |
| **Front end** | Vite single-page app, plain JavaScript and CSS |
| **Server** | Cloudflare Pages Functions, one router for all of `/api/*` |
| **Storage** | Cloudflare KV: catalogue, covers, PDFs, orders |
| **Payments** | Razorpay |
| **Email** | Brevo, with Resend as the alternative |
| **Visitor stats** | Cloudflare Web Analytics, cookieless |
| **Type** | Space Grotesk and Inter, self-hosted |
| **Tests** | Node's built-in test runner |

**Fast by design.** Home is drawn at build time. The shop and book pages are drawn on the server with the live catalogue. Motion runs once, never loops, and switches off under "reduce motion".

## [ Getting started ]

You need the Node version in [`.node-version`](.node-version) (22).

```bash
git clone https://github.com/sahil-naseer/tamyiz.git
cd tamyiz
npm install
cp .env.example .env
npm run dev
```

The local server answers `/api/*` with the same code that runs on Cloudflare, and keeps uploads in `.local-store/`. Set an admin password of 12 or more characters in `.env`, then add your first e-book at `/admin`.

| Command | What it does |
| :-- | :-- |
| `npm run dev` | Local development server |
| `npm test` | Payment, download, admin and security tests |
| `npm run build` | Production build and one HTML file per fixed page, into `dist/` |
| `npm run cf:dev` | Builds, then runs on Cloudflare's runtime with a local KV store |
| `npm run preview` | Serves the last build |
| `npm run css:unused` | Lists CSS rules that nothing uses |
| `npm run css:overridden` | Lists CSS declarations that a later rule always replaces |

<details>
<summary><b>Settings</b> (names only; values never go in this repository)</summary>

<br />

Locally they live in `.env` (Vite) or `.dev.vars` (Wrangler), both ignored by git. In production they are set in Cloudflare Pages. Notes for each are in [`.env.example`](.env.example).

| Name | Used for | Needed |
| :-- | :-- | :-- |
| `TAMYIZ_STORE` | KV namespace binding (not a variable) | Production |
| `TAMYIZ_ADMIN_PASSWORD` or `ADMIN_PASSWORD` | `/admin` login | For `/admin` |
| `ADMIN_SESSION_SECRET` | Signs admin sessions and login codes | Recommended |
| `ADMIN_OTP_EMAIL` | Emails a login code as a second step (needs Brevo) | Optional |
| `RAZORPAY_KEY_ID` | Razorpay checkout | To sell |
| `RAZORPAY_KEY_SECRET` | Razorpay checkout and signature checks | To sell |
| `RAZORPAY_WEBHOOK_SECRET` | Verifies Razorpay's webhook | For the webhook |
| `DOWNLOAD_SECRET` | Signs download links | Recommended |
| `BREVO_API_KEY` | Receipt and recovery emails | For email |
| `RESEND_API_KEY` | Alternative email provider | Optional |
| `RECEIPT_FROM` | Sender address for emails | Optional |
| `CF_API_TOKEN`, `CF_ACCOUNT_ID`, `CF_SITE_TAG` | Visitor stats on `/admin` | Optional |
| `SITE_URL` | Server-side site address, if not the default | Optional |
| `TAMYIZ_SANDBOX` | Simulated purchases for local testing | **Never in production** |

</details>

## [ Project structure ]

```text
tamyiz/
├── index.html              the shop's start page
├── admin.html              the admin dashboard's start page
├── src/
│   ├── data/               site settings, catalogue, SEO, FAQ
│   ├── scripts/            the app, the bag, drawings, motion
│   │   └── pages/          one file per page
│   └── styles/             the stylesheets
├── functions/              Cloudflare Pages Functions
│   ├── api/                all of /api/*
│   ├── edition/            e-book pages, drawn with the live catalogue
│   ├── editions.js         the shop page
│   └── sitemap.xml.js      the sitemap
├── server/                 payments, downloads, admin, reviews, router
├── scripts/                build and CSS tools
├── tests/                  npm test
└── public/                 images, security headers, redirects, Vee
```

## [ Security ]

- **The server decides.** Prices, items and the payment mode never come from the browser.
- **Two checks before unlocking.** The payment signature must match, and Razorpay must confirm the payment covers the order.
- **PDFs are never public.** Each download link is HMAC-signed, lasts one year and allows 10 downloads. A full refund switches it off.
- **Guarded admin.** HttpOnly, Secure, SameSite=Strict sessions that end on the server at logout, login lockout, and optional email codes.
- **Strict headers.** A Content-Security-Policy with no inline scripts, no framing and no MIME sniffing.
- **Rate limits** across `/api/*`, kept in memory so a flood cannot use up the store's daily writes.
- **No secrets here.** This repository is public, and every key lives in Cloudflare.

Found a security problem? Please report it privately to [tamyiz.co@gmail.com](mailto:tamyiz.co@gmail.com), not in a public issue.

## [ Founders ]

<table>
  <tr>
    <td align="center" width="50%" valign="top">
      <img src="public/assets/images/founders/basit-portrait.webp" width="200" alt="Portrait of Basit Majeed" /><br /><br />
      <b>Basit Majeed</b><br />
      <sub>Co-founder · Security &amp; Research</sub><br /><br />
      <i>Knowledge carries responsibility.</i><br /><br />
      <a href="https://www.linkedin.com/in/basit-najadi-93944a445">LinkedIn</a> · <a href="https://x.com/Najadifbfw">X</a>
    </td>
    <td align="center" width="50%" valign="top">
      <img src="public/assets/images/founders/sahil-portrait.webp" width="200" alt="Portrait of Sahil Naseer" /><br /><br />
      <b>Sahil Naseer</b><br />
      <sub>Co-founder · AI/ML &amp; Build</sub><br /><br />
      <i>Nothing stays unless it earns its place.</i><br /><br />
      <a href="https://www.linkedin.com/in/sahil-naseer/">LinkedIn</a> · <a href="https://x.com/sahilnaseer0123">X</a>
    </td>
  </tr>
</table>

---

<p align="center">
  <b>Learn to tell the difference.</b><br /><br />
  <a href="https://tamyiz.pages.dev">Shop</a> ·
  <a href="https://tamyiz.pages.dev/philosophy">How we write</a> ·
  <a href="https://tamyiz.pages.dev/atelier">About us</a> ·
  <a href="https://www.instagram.com/tamyiz.co/">Instagram</a> ·
  <a href="https://tamyiz.pages.dev/legal/contact">Contact</a>
</p>

<p align="center"><sub>TAMYIZ™. The code is public to read; no open-source licence is granted.</sub></p>
