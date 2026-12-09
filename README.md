# Pokies Vault

Pokies Vault is a full-stack React, TypeScript, and Express web application for tracking, verifying, and auditing wallet balances, domain health, and public promotions across shared casino portals.

## Core Features

- **Domain Catalog & Directory:** Grouped catalog (`New`, `Best`, `Unverified`, `Instant share bonuses`, `Added by you`, and `Latest`), live search, `Not visited`, `Wallets`, `View: Groups / One / Two`, `My accounts only`, and multi-mode sorting.
- **Bonus Fetcher & Account Sync:** Local-only credential storage (primary + 3 fallback logins), 3-worker concurrent sync with live telemetry, outgoing IP & mask info, single-domain check, full-catalog scan, and balance diff detection.
- **Domain Intel:** Real-time status counters (`total`, `up`, `slow`, `redirect`, `down`), single and `.txt`/`.csv` bulk import, multi-select removal, and latency-measured status checks.
- **Bonus Finder:** Public promotion loader (no sign-in required) with slot filters (`Signup`, `Share`, `Daily`, `Birthday`), amount type, numeric ranges, sorting, and pagination.
- **Themes & Responsible Gambling:** 6 switchable themes (`Vault`, `Emerald`, `Arctic`, `Ember`, `Royal`, `Amber`) plus 18+ Gambling Help Online and BetStop links.
- **iOS & Android PWA + Accessibility:** Installable Progressive Web App with offline caching, Apple & Android home-screen icons, safe-area inset handling, thumb-friendly mobile bottom navigation, skip-to-content link, keyboard Escape modal dismissal, ARIA live status announcements, 44px+ touch targets, and `prefers-reduced-motion` support.

## Running Locally

```bash
npm install
npm run dev
```

The server listens on `http://0.0.0.0:3000`.
