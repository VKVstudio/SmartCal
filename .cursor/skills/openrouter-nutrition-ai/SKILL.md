---
name: openrouter-nutrition-ai
description: OpenRouter nutrition and coach calls, image compression, JSON parsing, CIS dish recognition, demo fallback, retries.
---

# OpenRouter nutrition and coach AI

Use this when changing photo/text recognition, coach plan/advice, prompts, or model fallback.

## Models

Primary: `qwen/qwen4-35b-a3b` via `OPENROUTER_MODEL`.
Fallbacks: `OPENROUTER_FALLBACK_MODEL` (`qwen/qwen3.8-flash`) then `OPENROUTER_FALLBACK_MODEL_2` (Gemini Flash).
Call OpenRouter only from Pages Functions (`functions/lib/openrouter.ts`). Never from the browser.

If `OPENROUTER_API_KEY` is empty, keep demo mode working (`shared/demo.ts`, `shared/coach.ts`) and let the UI show the demo banner.

## Photo path

1. Client compresses to ~1024 px JPEG (`src/image.ts`).
2. `POST /api/analyze/photo` multipart field `image`.
3. Backend sends a data URL to the vision model with `shared/prompts.ts`.
4. Parse with `parseRecognition()` — strip fences, recompute totals, clamp confidence.

## Text / voice path

Voice is transcribed in the browser (`ru-RU`) and sent to `POST /api/analyze/text`.
Understand CIS / Armenian / Georgian names: хинкали, долма/толма, лаваш, хаш, борщ, хачапури.

## Coach

- `POST /api/coach/plan` uses food averages, weight trend, steps, `user_health_profile`, and today's check-in.
- `POST /api/coach/advice` returns 1–3 warm Russian sentences.
- Validate plan JSON with `parseWorkoutPlan()`.
- Recovery days if energy/sleep/soreness is poor. Do not treat an unfinished first day as a steep deficit.

## Failures

- Try the model chain in order.
- Invalid JSON: one clean parse attempt, then a Russian error.
- Never leak API keys in logs or responses.
- User always edits grams before save; persist both AI estimate and correction.
