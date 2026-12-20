# Checkpoint — SmartCal (2026-12-21)

## Выполнено и закоммичено локально (push/deploy не выполнялись)

- `dc29333` — `docs/AUDIT-2026-12.md`: аудит и граница между детерминированным кодом и Qwen 4.
- `6e2da0d` — Фаза 1: миграция `0004`, `POST /api/workouts/check`, защита `completed = 1` в `saveWorkoutPlan`, фиксы `coach/advice.ts`, `refreshHabits`, upsert `favorites`.
- `a86222d` — Фаза 2: миграция `0005`, `shared/prompts/`, `shared/context.ts`, `calm`/`flare` правила в `shared/medical-rules.ts` (включая `сдст`), 4 режима целей, метрики плотности и 7-дневного среднего, `suggestTopUps`.
- `8136ad2` — Фаза 3: миграция `0006`, `shared/exercises.ts` (30+ упражнений без заглушек), `shared/weather.ts`, `GET /api/weather`, `POST /api/workouts/{override,swap}`, обновлённые `workouts.ts`, `sheets.ts` (`exerciseSheet`), `profile.ts`.
- `9fc1cd8` — Фаза 4: миграция `0007`, `classifyMealTypeByRhythm` (`second_breakfast`), `PATCH /api/meals/:id`, перебор `--over`, автовысота textarea, 3-кол. кнопки масла, `z-index: 50` для модалок, хронология `eaten_at`, синхронизация timezone устройства.
- `3218393` — Фаза 5: миграция `0008`, `shared/cycle.ts`, `POST /api/sync/token`, `POST /api/sync/activity` (Bearer, `user_id` из токена), `POST /api/sync/manual`, `POST /api/analyze/activity` (+ подсказки `ticwatch_mobvoi`).
- `483649c` — Фаза 7: миграция `0009`, `shared/push-policy.ts`, `functions/api/push/{subscribe,unsubscribe}.ts`, `workers/push/` (код, без деплоя), `public/sw.js` (`smartcal-shell-v5`, кэш `/visuals/`, push), `docs/DEPLOY.md`.
- `ceb7118` — Rate limit (60/ч) для `POST /api/sync/activity`.
- `1917605` — Обновлённая документация и вычитка текстов.
- `2f627e8` — Мобильная полировка (360/430 px).
- `eca98d0` — Обезличенные клинические правила: геморрой III+ стадии (постоянные запреты), активный очаг РС, тошнота/рвота.
- `986ac5b` — 15 Nano Banana WebP-ассетов (`5,5–20,3 КБ`, `768×576`) подключены в UI и SW `smartcal-shell-v5`.
- Миграция `0010`: `day_cutoff_hour` (день от сна ко сну, 0–8 ч, по умолчанию 00:00).

## Осталось по визуалам

- 7 схем упражнений упёрлись в 5-часовой лимит квоты Nano Banana (HTTP 429): `towel_row_standing`, `balance_single_leg_support`, `thoracic_open_wall`, `heel_raise_support`, `side_lying_clamshell`, `band_side_step`, `wall_angel_gentle`. Пока подключены ближайшие схемы и обложки форматов (без битых ссылок).

## Web Push Worker (`workers/push/`)

- Код готов, но **НЕ задеплоен** (VAPID-ключи не создавались, пуши выключены по умолчанию).

## Проверено

- `npm run typecheck`: OK (0 ошибок).
- `npm test`: OK (21 passed, 1 skipped live test; 78 passed, 1 skipped).
- `npm run build`: OK.
- `npm run db:migrate:local`: OK (миграции `0004`–`0009` применены к локальной D1).

## Ожидает решения / не задеплоено

- **Фаза 6 (визуалы Nano Banana):** готовы 4 пробных изображения в `C:\Users\user\.gemini\antigravity\brain\fb6540af-eb63-4f2f-9f84-61a048b00756\visual-samples.md`. Массовая генерация оставшихся ~17 ассетов и конвертация в WebP (`<= 60 КБ`) ждут одобрения пользователя.
- **Прогон мобильного UI на залогиненных аккаунтах:** локальный `wrangler pages dev` запущен на `http://127.0.0.1:8788`.
- **Не задеплоено (нужно отдельное разрешение):** удалённые миграции D1 (`--remote`), деплой Pages, деплой `workers/push/` и генерация/установка VAPID-ключей.
- **Персональные данные:** диагнозы пользователей не захардкожены в код и сиды. Вводятся вручную в профиле; `device_preset = 'ticwatch_mobvoi'` включается SQL-командой из `docs/DEPLOY.md`.
