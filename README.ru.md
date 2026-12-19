<p align="center">
  <img src="docs/assets/smartcal-logo.svg" alt="Логотип SmartCal" width="96" height="96">
</p>

<h1 align="center">SmartCal</h1>

<p align="center">
  <b>Записывайте еду по фото, фразе или голосу — калории, чек-ин самочувствия и недельный план движения в одном русскоязычном PWA.</b>
</p>

<p align="center">
  <a href="README.md">English</a> | <b>Русский</b>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/status-v0.1.0--beta-f59e0b?style=flat-square" alt="status: v0.1.0-beta">
  <img src="https://img.shields.io/badge/stack-Cloudflare%20Pages%20%2B%20D1-f38020?style=flat-square" alt="stack: Cloudflare Pages + D1">
  <img src="https://img.shields.io/badge/AI-OpenRouter%20Qwen4%2035B%20A3B-6b4fbb?style=flat-square" alt="AI: OpenRouter Qwen4 35B A3B">
  <img src="https://img.shields.io/badge/license-MIT-2ea44f?style=flat-square" alt="license: MIT">
</p>

<table>
  <tr>
    <td width="62%"><img src="docs/assets/screenshots/desktop-today.png" alt="SmartCal: экран «Сегодня» на компьютере" width="100%"></td>
    <td width="38%"><img src="docs/assets/screenshots/mobile-today.png" alt="SmartCal: экран «Сегодня» на телефоне" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Сегодня на компьютере:</b> кольцо калорий, БЖУ, фото / голос / текст, дневник и чек-ин за несколько секунд.</sub></td>
    <td align="center"><sub><b>Сегодня на телефоне:</b> та же Bento-сетка, крупные плитки записи и нижняя навигация из четырёх вкладок.</sub></td>
  </tr>
  <tr>
    <td width="62%"><img src="docs/assets/screenshots/desktop-workouts.png" alt="SmartCal: недельный план тренировок на компьютере" width="100%"></td>
    <td width="38%"><img src="docs/assets/screenshots/mobile-workouts.png" alt="SmartCal: недельный план тренировок на телефоне" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Тренировки на компьютере:</b> недельный план ходьбы или восстановления по еде, шагам и самочувствию.</sub></td>
    <td align="center"><sub><b>Тренировки на телефоне:</b> отметить сессию одним нажатием. Выполненная прогулка идёт в серию движения.</sub></td>
  </tr>
</table>

<sub>Настоящие скриншоты текущего PWA в локальном демо-режиме (ключ OpenRouter не задан). В дневнике учебные записи с визуальной проверки, а не рекламный макет.</sub>

---

## Зачем SmartCal

Обычные трекеры заставляют искать блюдо в базе. SmartCal рассчитан на повседневные тарелки кухни СНГ, Армении и Грузии: сфотографируйте еду, скажите, что съели, или напишите короткую фразу — и поправьте граммы перед сохранением.

- **Быстрая запись:** фото, голос (`ru-RU`) или текст, затем черновик, который можно править.
- **Два личных аккаунта:** каждый видит только свои приёмы пищи, вес, шаги, заметки о здоровье и планы.
- **Привычка без чувства вины:** серии, миссии дня и значки в тёплом тоне «в доску свой».
- **Коуч с учётом самочувствия:** сон, энергия, травмы и слишком жёсткий дефицит могут сделать недельный план мягче.
- **Дёшево в работе:** Cloudflare Pages + D1, OpenRouter только с бэкенда. Фото сжимается на телефоне и не хранится.

Живое приложение: [smartcal.vkvstudio.com](https://smartcal.vkvstudio.com).

---

## Как это работает

Телефон обращается только к `smartcal.vkvstudio.com`. Pages отдаёт PWA. Pages Functions под `/api/*` держат cookie сессии, D1 и ключ OpenRouter.

```mermaid
flowchart LR
    A[SmartCal PWA<br/>фото / голос / текст] --> B[Cloudflare Pages<br/>smartcal.vkvstudio.com]
    B --> C[Pages Functions<br/>/api/*]
    C --> D[(Cloudflare D1<br/>smartcal-db)]
    C --> E[OpenRouter<br/>qwen/qwen4-35b-a3b]
    E -.-> F[Запасные модели<br/>qwen3.8-flash / Gemini Flash]
```

1. Клиент уменьшает фото примерно до 1024 px и отправляет его на `/api/analyze/photo` либо шлёт текст на `/api/analyze/text`.
2. Функция просит `qwen/qwen4-35b-a3b` вернуть строгий JSON: названия блюд, граммы, ккал, белки / жиры / углеводы, уверенность.
3. Вы правите черновик и сохраняете его в дневник. Итоги дня, серии и коуч читают только ваш `user_id`.
4. Если `OPENROUTER_API_KEY` нет, локальный демо-разбор и демо-план оставляют приложение рабочим.

---

## Возможности

- **Изоляция двух пользователей:** вход по PIN, HttpOnly cookie с HMAC, каждый запрос ограничен `user_id`.
- **Запись еды:** фото, голос и текст, названия блюд СНГ и правка граммов до сохранения.
- **Сводка дня:** остаток ккал, белки / жиры / углеводы, приёмы по завтраку / обеду / ужину / перекусу, вес и шаги.
- **Ритм в духе Duolingo:** серии записей, белка и движения, миссии дня, значки и дружелюбное кольцо чек-ина.
- **Состояние здоровья:** базовый профиль (травмы, инвентарь, темп, заметки) и чек-ин в одно касание: энергия, настроение, сон, крепатура.
- **Адаптивный недельный план:** `POST /api/coach/plan` и `POST /api/coach/advice` учитывают еду, БЖУ, тренд веса, шаги, профиль здоровья и сегодняшний чек-ин.
- **Прогресс:** графики калорий, белка, веса и шагов за 7 и 30 дней.
- **PWA:** установка в Android Chrome, service worker оболочки, камера и микрофон.

---

## Быстрый старт

Нужны Node.js 20+ и npm.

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

Откройте [http://127.0.0.1:8788](http://127.0.0.1:8788). Локальные демо-PIN: `valerii` / `1950`, `user2` / `2026`. После первого входа в продакшене смените PIN.

Проверки:

```bash
npm run typecheck
npm test
npm run build
```

### Деплой на Cloudflare Pages

База D1 `smartcal-db` (`d904db1a-ff84-46bd-a97a-bca818456b1a`) и DNS-запись `smartcal.vkvstudio.com` → `smartcal.pages.dev` (с проксированием) уже созданы в Cloudflare. Дальше:

```bash
npx wrangler d1 migrations apply smartcal-db --remote
node scripts/seed.mjs --remote
npx wrangler pages secret put OPENROUTER_API_KEY --project-name smartcal
npx wrangler pages secret put SESSION_SECRET --project-name smartcal
npm run build
npx wrangler pages deploy dist --project-name smartcal
```

Деплой из Git: команда сборки `npm run build`, каталог `dist`. Подробности: [`docs/DEPLOY.md`](docs/DEPLOY.md).

---

## Документация

- [`docs/PRD.md`](docs/PRD.md) — требования к продукту
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — Pages, Functions, D1, API
- [`docs/PROMPTS.md`](docs/PROMPTS.md) — промпты распознавания и коуча
- [`docs/DEPLOY.md`](docs/DEPLOY.md) — деплой на Cloudflare Pages
- [`docs/ROADMAP.md`](docs/ROADMAP.md) — что уже сделано и что дальше
- [`AGENTS.md`](AGENTS.md) — правила для ИИ-агентов

---

## Лицензия

MIT License. Copyright (c) 2026 VKV Studio. См. [`LICENSE`](LICENSE).

Вопросы: **hello@vkvstudio.com**

---

<div align="center">
  <a href="https://github.com/VKVstudio/.github/blob/main/DONATE.md">
    <img src="https://raw.githubusercontent.com/VKVstudio/.github/main/assets/support-button.svg" alt="Поддержать разработку" height="40" />
  </a>
  <br>
  <sub>Если проект сэкономил вам время, поддержите его развитие.</sub>
</div>
