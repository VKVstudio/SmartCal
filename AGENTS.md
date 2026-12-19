# AGENTS.md — правила для ИИ-агентов

Этот файл читают ИИ-агенты, которые работают с репозиторием SmartCal. Прочитай его целиком перед изменениями.

## Контекст проекта

- **SmartCal** — трекер калорий, самочувствия и движения. PWA на Android.
- Сейчас **два пользователя**, данные строго разделены по `user_id`.
- Владелец: Валерий Карпов (VKV Studio). Общение с владельцем — **на русском**.
- Ввод еды: фото, текст, голос. Коуч учитывает еду, вес, шаги, профиль здоровья и ежедневный чек-ин.
- Тон продукта: тёплый, «в доску свой», без стыда и лекций.
- Подробности: [README.md](README.md), [README.ru.md](README.ru.md), [docs/PRD.md](docs/PRD.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/PROMPTS.md](docs/PROMPTS.md), [docs/ROADMAP.md](docs/ROADMAP.md), [docs/DEPLOY.md](docs/DEPLOY.md).
- Навыки репозитория: `.cursor/skills/`.

## Стек

- Фронтенд: Vite + TypeScript PWA в `src/`, статика в `public/`.
- Бэкенд: Cloudflare Pages Functions в `functions/api/`.
- Общий код: `shared/`.
- БД: Cloudflare D1, миграции в `migrations/`.
- Модель: `OPENROUTER_MODEL` (по умолчанию `qwen/qwen4-35b-a3b`) и fallback-переменные.
- Адрес: `https://smartcal.vkvstudio.com`, API на том же origin.

Не публикуй это приложение на сторонний хостинг вместо Cloudflare Pages.

## Секреты

- Не коммить `.dev.vars`, ключи, PIN-хеши продакшена.
- Локально секреты только в `.dev.vars`. Шаблон — `.dev.vars.example`.
- В продакшене: `wrangler pages secret put`.
- Никаких `VITE_*` для ключей. Фронтенд ходит только в `/api/*`.

## Изменения

- Схему БД меняй только новой миграцией.
- Каждый запрос к данным пользователя фильтруй по `user_id` из сессии.
- Не ослабляй изоляцию двух аккаунтов.
- UI-строки — на русском, файл `src/i18n/ru.ts`.
- Ответ модели валидируй. Фото уменьшай на клиенте до ~1024 px.
- Если ключа OpenRouter нет, должен работать демо-режим.

## Тесты

```bash
npm run typecheck
npm test
npm run build
```

Тесты не ходят во внешние API. Живые проверки — только против локального `wrangler pages dev`.

## Запуск

```bash
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run db:seed:local
npm run build
npx wrangler pages dev dist --port 8788 --ip 127.0.0.1
```
