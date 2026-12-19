# ARCHITECTURE — архитектура SmartCal

Статус: соответствует реализации 2026-12-19.

## 1. Компоненты

- **PWA** (`src/`, `public/`) — Bento UI, 4 вкладки: Сегодня, Тренировки, Прогресс, Профиль.
- **Cloudflare Pages** — статика на `smartcal.vkvstudio.com`.
- **Pages Functions** (`functions/api/`) — API на том же origin.
- **D1** binding `DB`, база `smartcal-db`.
- **OpenRouter** вызывается только с бэкенда.

Фото уменьшается на клиенте и после распознавания не сохраняется.

## 2. Модели

- Основная: `qwen/qwen4-35b-a3b` (`OPENROUTER_MODEL`)
- Запасные: `OPENROUTER_FALLBACK_MODEL` (`qwen/qwen3.8-flash`), `OPENROUTER_FALLBACK_MODEL_2` (Gemini Flash)
- Без `OPENROUTER_API_KEY` включается локальный демо-разбор и демо-план.

Голос: Web Speech API в браузере, без отдельного STT-ключа.

## 3. Авторизация на двоих

- `users.pin_hash` — PBKDF2-SHA256 через Web Crypto.
- Cookie `smartcal_session`: HMAC-SHA256, HttpOnly, SameSite=Lax, Secure на HTTPS.
- Все выборки meals / items / weights / metrics / health / workouts фильтруются по `user_id` сессии.

Локальный сид: `valerii` и `user2`.

## 4. Модель данных

| Таблица | Назначение |
|---|---|
| `users` | два аккаунта, профиль тела, флаг онбординга |
| `settings` | цели, праздничный режим, голос советов, timezone |
| `meals` / `meal_items` | дневник, исходная оценка модели и правки |
| `weight_logs` | вес |
| `daily_metrics` | шаги |
| `user_health_profile` | уровень, травмы, инвентарь, темп, заметки |
| `health_checkins` | энергия, настроение, сон, крепатура |
| `workout_plans` / `workout_logs` | недельный план и отметки выполнения |
| `achievements` | значки |

## 5. JSON распознавания

Схема: `image_type`, `items[]` с `name`, `grams`, `per_100g`, `fiber_g`, `source` (`label` | `estimated`), плюс `total`, `meal_guess`, `needs_clarification`. `POST /api/analyze/photo` принимает файл `image` и JSON `{ image?, images? }`.

План коуча:

```json
{
  "title": "Неделя спокойного движения",
  "summary": "…",
  "days": [
    {
      "date": "2026-12-14",
      "weekday": "пн",
      "focus": "Шаги",
      "sessions": [{ "key": "walk", "title": "Прогулка 30 мин", "kind": "walk", "duration_min": 30, "notes": "…" }]
    }
  ]
}
```

## 6. API

Публичные: `GET /api/health`, `GET /api/auth/accounts`, `POST /api/auth/login`, `POST /api/auth/logout`.

После входа:

| Метод | Путь | Назначение |
|---|---|---|
| GET | `/api/auth/me` | текущий пользователь |
| POST | `/api/auth/pin` | смена пароля |
| POST | `/api/analyze/photo` | фото → черновик |
| POST | `/api/analyze/text` | текст/голос → черновик |
| GET/POST | `/api/meals` | дневник |
| DELETE | `/api/meals/:id` | удалить приём |
| PATCH/DELETE | `/api/meal-items/:id` | правка граммов / удаление |
| GET | `/api/summary` | сводка дня |
| GET | `/api/history?days=7\|30` | история |
| GET/POST | `/api/weights` | вес |
| GET/POST | `/api/steps` | шаги |
| GET/PUT | `/api/settings` | цели |
| GET/PUT | `/api/profile` | имя, рост, вес |
| GET/PUT | `/api/health/profile` | профиль здоровья |
| GET/POST | `/api/health/checkins` | чек-ин дня |
| GET | `/api/habits` | серии, миссии, значки |
| GET/POST | `/api/coach/plan` | прочитать / собрать недельный план |
| POST | `/api/coach/advice` | совет дня |
| POST | `/api/advice` | алиас совета |
| POST | `/api/workouts/complete` | отметить сессию |
| GET | `/api/export?format=json\|csv` | выгрузка своих данных |

## 7. Промпты

Лежат в `shared/prompts.ts` и `shared/coach.ts`. Черновики — в [PROMPTS.md](PROMPTS.md).
