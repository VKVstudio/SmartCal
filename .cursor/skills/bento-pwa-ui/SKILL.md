---
name: bento-pwa-ui
description: Classic Bento-grid mobile-first PWA, Russian copy, 4-tab layout, accessibility, manifest and service worker.
---

# Bento PWA UI

Use this when changing SmartCal screens, copy, layout, or installability.

## Layout

Bottom/top nav has exactly four tabs: **Сегодня**, **Тренировки**, **Прогресс**, **Профиль**.

Today is a Bento grid:
- calories ring + remaining kcal
- Б/Ж/У bars
- capture tiles: Фото, Голос, Текст
- meal log by Завтрак / Обед / Ужин / Перекус with gram edits
- 1-tap health check-in
- weight and steps
- streaks / daily ring
- coach tip
- workout entry point

Keep cards: warm paper background, 22px radius, 1px border, light elevation. Mobile first (390×844), then 12-column desktop.

## Copy

- All UI strings in Russian, preferably via `src/i18n/ru.ts`.
- Tone: buddy-like, light humor, no guilt.
- Numbers: `ru-RU` locale.

## Capture

- Photo: `<input type="file" accept="image/*" capture="environment">`, then compress.
- Voice: Web Speech API `ru-RU`, text fallback if unsupported.
- Always show an editable review sheet before `POST /api/meals`.

## PWA

- `public/manifest.webmanifest`, icons 192/512 + maskable.
- `public/sw.js` caches the shell, never treats `/api/*` as static cache.
- Register the worker from `src/main.ts`.

## A11y

- Buttons and inputs need visible labels.
- Contrast on cream cards must stay readable.
- Tap targets ~42px or larger.
