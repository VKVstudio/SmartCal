# DEPLOY — Cloudflare Pages + D1

Хостинг только Cloudflare Pages: `smartcal.vkvstudio.com`. Не публикуй SmartCal на другой PaaS вместо этого адреса.

## 1. Переменные

Секреты Pages:

- `OPENROUTER_API_KEY`
- `SESSION_SECRET`

Обычные vars уже в `wrangler.toml`:

- `OPENROUTER_MODEL=qwen/qwen4-35b-a3b`
- `OPENROUTER_FALLBACK_MODEL=qwen/qwen3.8-flash`
- `OPENROUTER_FALLBACK_MODEL_2=google/gemini-2.5-flash`
- `OPENROUTER_BASE_URL=https://openrouter.ai/api/v1`
- `APP_BASE_URL=https://smartcal.vkvstudio.com`
- `APP_TIMEZONE=Asia/Yerevan`

Локально те же ключи плюс `SEED_USER1_PIN` / `SEED_USER2_PIN` лежат в `.dev.vars`.

## 2. D1

База уже создана в Cloudflare:

| Поле | Значение |
|---|---|
| `database_name` | `smartcal-db` |
| `database_id` | `d904db1a-ff84-46bd-a97a-bca818456b1a` |
| binding | `DB` |

Эти значения уже прописаны в `wrangler.toml`. Если база когда-нибудь будет пересоздана:

```bash
npx wrangler d1 create smartcal-db
```

и обновите `database_id`. В панели Pages binding должен называться `DB`.

## 3. Миграции и сид

```bash
npx wrangler d1 migrations apply smartcal-db --local
node scripts/seed.mjs --local

npx wrangler d1 migrations apply smartcal-db --remote
node scripts/seed.mjs --remote
```

Сид создаёт `valerii` и `user2`, если их ещё нет. PIN берутся из `SEED_USER1_PIN` / `SEED_USER2_PIN` или локальных значений по умолчанию. После продакшен-сида смените PIN.

## 4. Секреты

```bash
npx wrangler pages secret put OPENROUTER_API_KEY --project-name smartcal
npx wrangler pages secret put SESSION_SECRET --project-name smartcal
```

## 5. Сборка и деплой

Git-подключение Pages:

- команда сборки: `npm run build`
- каталог: `dist`
- Functions из `functions/` подхватятся сами

Вручную:

```bash
npm run build
npx wrangler pages deploy dist --project-name smartcal
```

Локально:

```bash
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run db:seed:local
npm run build
npx wrangler pages dev dist --port 8788 --ip 127.0.0.1
```

Проверка: `https://smartcal.vkvstudio.com/api/health`.

## 6. Домен и PWA

DNS-запись уже создана в Cloudflare:

- имя: `smartcal.vkvstudio.com`
- тип: `CNAME`
- цель: `smartcal.pages.dev`
- прокси: включён (оранжевое облако)

Если custom domain ещё не привязан в проекте Pages, добавьте `smartcal.vkvstudio.com` в Pages → Custom domains. Manifest, иконки 192/512, maskable и service worker уже лежат в `public/`. Запросы `/api/*` не кэшируются как оболочка приложения.

## 7. Чек-лист

- [x] `database_name = smartcal-db` и `database_id` прописаны
- [x] DNS `smartcal.vkvstudio.com` → `smartcal.pages.dev` создан и проксируется
- [ ] миграции `--remote` применены
- [ ] сид двух пользователей выполнен
- [ ] секреты заданы, в git их нет
- [ ] `/api/health` отвечает
- [ ] вход обоими PIN работает, чужие записи не видны
- [ ] PWA ставится на Android

## 8. Пресет устройств (`ticwatch_mobvoi`) и опциональный Web Push Worker

### Включение пресета TicWatch / Mobvoi Health для отдельного аккаунта
Флаг хранится в таблице `settings` строго по `user_id` (скрыт у остальных пользователей):

```bash
npx wrangler d1 execute smartcal-db --local --command "UPDATE settings SET device_preset = 'ticwatch_mobvoi' WHERE user_id = 1;"
```

### Опциональный Web Push Worker (`workers/push/`)
Код Worker лежит в `workers/push/` и **не деплоится автоматически**. Для включения по отдельному решению владельца:

1. Сгенерировать VAPID-ключи: `npx web-push generate-vapid-keys`.
2. Подставить `database_id` в `workers/push/wrangler.toml`.
3. Добавить секреты: `npx wrangler secret put VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` в каталоге `workers/push`.
4. Деплой: `npx wrangler deploy` (только после явного разрешения владельца).
