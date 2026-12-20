# ARCHITECTURE — архитектура SmartCal

Статус: соответствует реализации 2026-12-21 (миграции `0001`–`0010`).

## 1. Компоненты

- **PWA** (`src/`, `public/`) - Bento UI (светлая/тёмная тема), 4 вкладки: Сегодня, Тренировки, Прогресс, Профиль.
- **Cloudflare Pages** - статика и Pages Functions на `smartcal.vkvstudio.com`.
- **D1** binding `DB`, база `smartcal-db`.
- **OpenRouter** вызывается только с бэкенда (`functions/lib/openrouter.ts`).
- **Опциональный Web Push Worker** (`workers/push/`) - Cron + VAPID, по умолчанию выключен, **не задеплоен**.

Фото еды и скриншоты сжимаются на клиенте (~1024 px) и не сохраняются на сервере после разбора.

## 2. Модели

- Основная: `qwen/qwen4-35b-a3b` (`OPENROUTER_MODEL`).
- Запасные: `OPENROUTER_FALLBACK_MODEL` (`qwen/qwen3.8-flash`), `OPENROUTER_FALLBACK_MODEL_2` (`google/gemini-2.5-flash`).
- Без `OPENROUTER_API_KEY` работает автономный демо-режим.

## 3. Авторизация и изоляция

- Cookie `smartcal_session` (HMAC-SHA256, HttpOnly, SameSite=Lax) + PBKDF2-SHA256 `pin_hash`.
- Каждый пользовательский endpoint (`withUser`) фильтрует запросы строго по `user_id` из сессии.
- `POST /api/sync/activity` использует отдельную авторизацию `Authorization: Bearer <token>` (SHA-256 хеш в `sync_tokens`), `user_id` берётся только из найденного токена, Origin-проверка в `_middleware.ts` отключена только для этого пути, действует лимит 60 запросов/час.

## 4. Модель данных (миграции `0001`–`0009`)

| Таблица | Назначение |
|---|---|
| `users` | аккаунты, профиль тела, онбординг |
| `settings` | нормы КБЖУ, модули, `goal_mode` (`lose`/`maintain`/`gain`/`health`), `health_state` (`calm`/`flare`), `day_cutoff_hour` (день от сна ко сну, 0–8), `training_venue`, `wake_time`, `device_preset`, `week_rules_seen`, `cycle_last_start`, `cycle_length`, `cycle_hide_tips`, `weather_lat/lon/city`, `push_enabled`, `quiet_from`, `quiet_to` |
| `meals` / `meal_items` | дневник, `meal_type_manual`, `fiber_g`, `per100_*`, `nutrition_source`, `satiety_profile` |
| `weight_logs` | вес |
| `daily_metrics` | шаги, `active_minutes`, `resting_hr`, `stress_score`, `sleep_minutes`, `sleep_quality`, `source` |
| `user_health_profile` | ограничения, аллергии, предпочтения, медицинские заметки |
| `medical_markers` | подтверждённые лабораторные показатели |
| `health_checkins` | энергия, настроение, сон, крепатура |
| `workout_plans` / `workout_logs` | недельный план и завершённые сессии (`completed = 1` защищены от перезаписи) |
| `workout_checks` | постоянные чекбоксы упражнений `(user_id, week_start, day_index, item_id)` |
| `workout_day_overrides` | однодневное переключение на домашний блок (погода/гололёд) |
| `weather_cache` | серверный кэш Open-Meteo (4 ч, округлённые координаты без PII) |
| `sync_tokens` | SHA-256 хеши персональных токенов синхронизации |
| `coach_cache` | кэш советов дня с `state_hash` |
| `favorite_meals` | избранное (upsert по названию) |
| `water_logs`, `cycle_logs`, `achievements`, `rate_limits` | вода, цикл, значки, лимиты |
| `push_subscriptions`, `push_log` | подписки и журнал тихих Web Push |

## 5. Ключевые API

- Публичные: `GET /api/health`, `GET /api/auth/accounts`, `POST /api/auth/login`, `POST /api/auth/logout`.
- Питание и анализ: `POST /api/analyze/photo|text|recalc`, `GET/POST /api/meals`, `PATCH/DELETE /api/meals/:id`, `PATCH/DELETE /api/meal-items/:id`, `GET /api/summary`, `GET /api/history`, `GET/POST/DELETE /api/favorites`.
- Коуч и тренировки: `GET/POST /api/coach/plan`, `POST /api/coach/advice`, `POST /api/workouts/complete`, `POST /api/workouts/check`, `POST /api/workouts/override`, `POST /api/workouts/swap`, `GET /api/weather`.
- Активность и интеграции: `GET/POST /api/sync/token`, `POST /api/sync/activity` (Bearer), `POST /api/sync/manual`, `POST /api/analyze/activity`.
- Профиль и здоровье: `GET/PUT /api/settings`, `GET/PUT /api/profile`, `GET/PUT /api/health/profile`, `GET/POST /api/health/checkins`, `GET/POST/DELETE /api/medical/markers`, `POST /api/medical/parse`, `GET/POST /api/cycle`, `GET/POST /api/water`, `POST /api/push/subscribe`, `POST /api/push/unsubscribe`.

## 6. Service Worker

`public/sw.js` (`smartcal-shell-v5`): network-first для оболочки (без `/api/`), отдельный cache-first кэш `smartcal-visuals-v1` для `/visuals/`, обработчики `push` и `notificationclick`.
