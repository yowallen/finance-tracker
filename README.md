# Ledger

A private finance tracker for one account: monthly balance, bills, credit cards, savings, and a paluwagan. It runs in the browser on desktop and on Android and iPhone, and it can be added to the home screen.

## Setup

```bash
npm install
cp .env.example .env
```

Fill `.env` with the Firebase web config from the Firebase console. Those values are public in the built site. Restrict the API key by HTTP referrer, and turn off open sign-up in Firebase Authentication if this ledger is only for you.

```bash
npm run dev
```

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Local app |
| `npm test` | Unit tests, timezone pinned to Asia/Manila |
| `npm run typecheck` | TypeScript project build |
| `npm run lint` | ESLint |
| `npm run build` | Typecheck and production build |
| `npm run preview` | Serve the production build |
| `npm run deploy` | Build and publish `dist` to GitHub Pages |

The site is served from `/finance-tracker/` in production. Local dev uses `/`.

## Phone install

The app ships a web manifest and icons, and no service worker. Android and desktop Chrome can install it from More. On iPhone, use Share, then Add to Home Screen. Offline reading uses the Firestore cache while the app is open. A refresh with no network needs the browser to still have the page.

## Project notes

Older design notes live in `docs/`. They describe work that has already shipped.
