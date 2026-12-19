---
name: smartcal-qa
description: Typecheck, build, API/DB tests, two-user isolation, and visual verification for SmartCal.
---

# SmartCal QA

Run this before considering a change done.

## Commands

```bash
npm run typecheck
npm test
npm run build
```

Live API, after local Pages is up:

```bash
SMARTCAL_TEST_URL=http://127.0.0.1:8788 npx vitest run tests/api-live.test.ts
```

## Isolation

Log in as `valerii` and `user2`. A meal, weight, check-in, or workout created by one user must not appear for the other. Session comes only from the HttpOnly cookie.

## API validation

- Empty analyze text → 400
- Unauthenticated `/api/summary` → 401
- Check-in without energy/mood → 400
- Photo without file → 400

## Visual

Inspect both 390×844 and desktop:
- login
- Today Bento
- check-in
- workouts plan
- progress charts
- profile / health form

Fix overflow, clipped nav, and unreadable type before finishing.

## Demo mode

With empty `OPENROUTER_API_KEY`, photo/text/plan/advice still work and the banner is visible.
