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

## Deploying to Render

The app runs as a Node web service: Express serves the Vite build from `dist` and handles the API routes.

1. In Render, choose **New → Blueprint**, connect this GitHub repository, and apply the `render.yaml` Blueprint.
2. Set `GEMINI_API_KEY` in the service's **Environment** settings. Keep the key private; do not commit it to the repository.
3. Render builds with `npm ci && npm run build` and starts the production server with `npm start`. The Blueprint deploys from `main` and enables deploys when new commits are pushed.
4. To use a custom domain, first register/purchase it through a domain registrar. In Render, open the service's **Settings → Custom Domains** and add your domain (for example, both `example.com` and `www.example.com`). At your registrar or DNS provider, add the DNS records Render displays for those names. Render provisions HTTPS after DNS is verified.

The included Blueprint uses Render's free web-service plan. Free services can spin down when idle, so the first request after inactivity may take longer.
