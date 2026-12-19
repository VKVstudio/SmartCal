---
name: cloudflare-pages-d1
description: Cloudflare Pages, Pages Functions /api/*, D1 migrations, local wrangler pages dev, and deploy to smartcal.vkvstudio.com.
---

# Cloudflare Pages + D1 for SmartCal

Use this when changing hosting, API routes, schema, local preview, or production deploy.

## Layout

- Static PWA builds to `dist/` (`npm run build`).
- API lives in `functions/api/**`. Binding name is `DB`.
- Schema changes: new file in `migrations/`, never rewrite applied SQL.
- Config: `wrangler.toml`. Secrets never go there.
- Local secrets: `.dev.vars` from `.dev.vars.example`.

## Local loop

```bash
npm install
cp .dev.vars.example .dev.vars   # if missing
npm run db:migrate:local
npm run db:seed:local
npm run build
npx wrangler pages dev dist --port 8788 --ip 127.0.0.1
```

Health: `GET /api/health`. Pages serves `/api/*` from Functions; SPA fallback is `public/_redirects`.

If you change frontend code, rebuild `dist` before `wrangler pages dev`, or run Vite separately only when Functions are already up.

## D1 rules

- Every user-owned query includes `user_id = ?` from the session, never from the client body.
- Tables: `users`, `settings`, `meals`, `meal_items`, `weight_logs`, `daily_metrics`, `user_health_profile`, `health_checkins`, `workout_plans`, `workout_logs`, `achievements`.
- Seed two users with `node scripts/seed.mjs --local`.
- Remote: `npx wrangler d1 migrations apply smartcal-db --remote`.
- Production D1: name `smartcal-db`, id `d904db1a-ff84-46bd-a97a-bca818456b1a`, binding `DB`.

## Auth

- PIN hash: PBKDF2 via Web Crypto in `shared/crypto.ts`.
- Session cookie: HMAC-SHA256, HttpOnly. `SESSION_SECRET` is required.
- Do not put tokens in `localStorage`.

## Deploy

Target host is Cloudflare Pages at `smartcal.vkvstudio.com`. Do not publish this app to another host as a substitute.

```bash
# D1 smartcal-db already exists: d904db1a-ff84-46bd-a97a-bca818456b1a
npx wrangler d1 migrations apply smartcal-db --remote
npx wrangler pages secret put OPENROUTER_API_KEY --project-name smartcal
npx wrangler pages secret put SESSION_SECRET --project-name smartcal
npm run build
npx wrangler pages deploy dist --project-name smartcal
# DNS already set: smartcal.vkvstudio.com CNAME smartcal.pages.dev (proxied)
```

Git deploys: build command `npm run build`, output `dist`.
