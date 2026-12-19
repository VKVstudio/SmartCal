<p align="center">
  <img src="docs/assets/smartcal-logo.svg" alt="SmartCal logo" width="96" height="96">
</p>

<h1 align="center">SmartCal</h1>

<p align="center">
  <b>Log meals from a photo, a phrase, or your voice — then keep calories, health check-ins, and a weekly movement plan in one Russian-language PWA.</b>
</p>

<p align="center">
  <b>English</b> | <a href="README.ru.md">Русский</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/status-v0.1.0--beta-f59e0b?style=flat-square" alt="status: v0.1.0-beta">
  <img src="https://img.shields.io/badge/stack-Cloudflare%20Pages%20%2B%20D1-f38020?style=flat-square" alt="stack: Cloudflare Pages + D1">
  <img src="https://img.shields.io/badge/AI-OpenRouter%20Qwen4%2035B%20A3B-6b4fbb?style=flat-square" alt="AI: OpenRouter Qwen4 35B A3B">
  <img src="https://img.shields.io/badge/license-MIT-2ea44f?style=flat-square" alt="license: MIT">
</p>

<table>
  <tr>
    <td width="62%"><img src="docs/assets/screenshots/desktop-today.png" alt="SmartCal desktop Today dashboard" width="100%"></td>
    <td width="38%"><img src="docs/assets/screenshots/mobile-today.png" alt="SmartCal mobile Today dashboard" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Desktop Today:</b> calorie ring, macros, photo / voice / text capture, diary, and a 5-second health check-in.</sub></td>
    <td align="center"><sub><b>Mobile Today:</b> the same Bento layout, thumb-friendly capture tiles, and a 4-tab bar.</sub></td>
  </tr>
  <tr>
    <td width="62%"><img src="docs/assets/screenshots/desktop-workouts.png" alt="SmartCal desktop weekly workout plan" width="100%"></td>
    <td width="38%"><img src="docs/assets/screenshots/mobile-workouts.png" alt="SmartCal mobile weekly workout plan" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Desktop Workouts:</b> a weekly walking or recovery plan built from food, steps, and how you feel.</sub></td>
    <td align="center"><sub><b>Mobile Workouts:</b> mark a session done in one tap. Completed walks feed the activity streak.</sub></td>
  </tr>
</table>

<sub>Real screenshots of the current PWA in local demo mode (OpenRouter key not set). The diary shows sample meals used during visual QA, not a curated marketing mockup.</sub>

---

## Why SmartCal

Most calorie apps make you search a food database. SmartCal is built for everyday CIS, Armenian, and Georgian plates: photograph the meal, say what you ate, or type a short phrase, then correct grams before saving.

- **Fast logging:** photo, voice (`ru-RU`), or text, then an editable draft.
- **Two private accounts:** each person sees only their own meals, weight, steps, health notes, and plans.
- **Habit loop without guilt:** streaks, daily missions, and badges in a buddy-like tone.
- **Health-aware coaching:** sleep, energy, injuries, and a steep calorie deficit can soften the weekly plan.
- **Cheap to run:** Cloudflare Pages + D1, OpenRouter only from the backend. Photos are compressed on the phone and not stored.

Live app: [smartcal.vkvstudio.com](https://smartcal.vkvstudio.com).

---

## How it works

The phone talks only to `smartcal.vkvstudio.com`. Pages serves the PWA. Pages Functions under `/api/*` own the session cookie, D1, and the OpenRouter key.

```mermaid
flowchart LR
    A[SmartCal PWA<br/>photo / voice / text] --> B[Cloudflare Pages<br/>smartcal.vkvstudio.com]
    B --> C[Pages Functions<br/>/api/*]
    C --> D[(Cloudflare D1<br/>smartcal-db)]
    C --> E[OpenRouter<br/>qwen/qwen4-35b-a3b]
    E -.-> F[Fallback models<br/>qwen3.8-flash / Gemini Flash]
```

1. The client resizes a meal photo to about 1024 px and posts it to `/api/analyze/photo`, or sends text to `/api/analyze/text`.
2. The function asks `qwen/qwen4-35b-a3b` for strict JSON: dish names, grams, kcal, protein / fat / carbs, confidence.
3. You edit the draft, then save it to your diary. Daily totals, streaks, and the coach read only your `user_id`.
4. If `OPENROUTER_API_KEY` is missing, a local demo parser and demo workout planner keep the app usable.

---

## Features

- **Two-user isolation:** PIN login, HttpOnly HMAC session cookie, every query scoped by `user_id`.
- **Food logging:** photo, voice, and text, with CIS dish names and gram edits before save.
- **Daily dashboard:** remaining kcal, protein / fat / carbs, meals by breakfast / lunch / dinner / snack, weight, and steps.
- **Duolingo-style retention:** logging, protein, and activity streaks, daily missions, badges, and a friendly check-in ring.
- **Health state:** baseline profile (injuries, equipment, pace, notes) plus a 1-tap daily check-in for energy, mood, sleep, and soreness.
- **Adaptive weekly plan:** `POST /api/coach/plan` and `POST /api/coach/advice` use recent food, macros, weight trend, steps, health profile, and today's check-in.
- **Progress:** 7-day and 30-day charts for calories, protein, weight, and steps.
- **PWA:** installable on Android Chrome, app-shell service worker, camera and microphone.

---

## Quick start

Needs Node.js 20+ and npm.

```bash
git clone https://github.com/VKVstudio/SmartCal.git
cd SmartCal
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run db:seed:local
npm run build
npx wrangler pages dev dist --port 8788 --ip 127.0.0.1
```

Open [http://127.0.0.1:8788](http://127.0.0.1:8788). Local demo PINs: `valerii` / `1950`, `user2` / `2026`. Change them after the first production login.

Checks:

```bash
npm run typecheck
npm test
npm run build
```

### Cloudflare Pages deploy

The D1 database `smartcal-db` (`d904db1a-ff84-46bd-a97a-bca818456b1a`) and the DNS record `smartcal.vkvstudio.com` → `smartcal.pages.dev` (proxied) are already in Cloudflare. Remaining steps:

```bash
npx wrangler d1 migrations apply smartcal-db --remote
node scripts/seed.mjs --remote
npx wrangler pages secret put OPENROUTER_API_KEY --project-name smartcal
npx wrangler pages secret put SESSION_SECRET --project-name smartcal
npm run build
npx wrangler pages deploy dist --project-name smartcal
```

Git deploys: build command `npm run build`, output directory `dist`. Full notes: [`docs/DEPLOY.md`](docs/DEPLOY.md).

---

## Documentation

- [`docs/PRD.md`](docs/PRD.md) — product requirements
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — Pages, Functions, D1, API
- [`docs/PROMPTS.md`](docs/PROMPTS.md) — recognition and coach prompts
- [`docs/DEPLOY.md`](docs/DEPLOY.md) — Cloudflare Pages deploy
- [`docs/ROADMAP.md`](docs/ROADMAP.md) — what is done and what comes next
- [`AGENTS.md`](AGENTS.md) — notes for coding agents

---

## License

MIT License. Copyright (c) 2026 VKV Studio. See [`LICENSE`](LICENSE).

Questions: **hello@vkvstudio.com**

---

<div align="center">
  <a href="https://github.com/VKVstudio/.github/blob/main/DONATE.md">
    <img src="https://raw.githubusercontent.com/VKVstudio/.github/main/assets/support-button.svg" alt="Support the work" height="40" />
  </a>
  <br>
  <sub>If this project saved you time, consider supporting its development.</sub>
</div>
