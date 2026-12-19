import "./styles.css";
import { client, ApiError } from "./api";
import { escapeHtml, n0, n1, parseGrams, pct, ruDate, ruTime } from "./format";
import { compressImage, validateImageFile } from "./image";
import { imageTypeLabel, mealTypeLabel, ru } from "./i18n/ru";
import { applyPortionMath, capitalizeDishName, roundTotals, sumItems } from "../shared/nutrition";
import { canSavePhotoDraft } from "../shared/photo";
import { PASSWORD_MAX_LENGTH } from "../shared/password";
import { canListen, listenRu, speakRu } from "./speech";

type Tab = "today" | "workouts" | "progress" | "profile";

const state: {
  tab: Tab;
  me: any;
  summary: any;
  habits: any;
  checkin: any;
  plan: any;
  history: any;
  historyDays: 7 | 30;
  healthProfile: any;
  accounts: Array<{ username: string; display_name: string }>;
  selectedUser: string;
  draft: any;
  mealType: string;
  advice: string;
  loading: boolean;
  sheet: "photo" | "text" | "voice" | "review" | null;
  photoComment: string;
  photoMode: "auto" | "plate" | "label";
  textValue: string;
  listening: boolean;
  deleteConfirmMealId: number | null;
} = {
  tab: "today",
  me: null,
  summary: null,
  habits: null,
  checkin: null,
  plan: null,
  history: null,
  historyDays: 7,
  healthProfile: null,
  accounts: [],
  selectedUser: "valerii",
  draft: null,
  mealType: guessMealType(),
  advice: "",
  loading: false,
  sheet: null,
  photoComment: "",
  photoMode: "auto",
  textValue: "",
  listening: false,
  deleteConfirmMealId: null,
};

const gramTimers = new Map<string, number>();

const app = document.querySelector<HTMLDivElement>("#app")!;

function guessMealType(): string {
  const h = new Date().getHours();
  if (h < 11) return "breakfast";
  if (h < 16) return "lunch";
  if (h < 21) return "dinner";
  return "snack";
}

function toast(message: string) {
  document.querySelector(".toast")?.remove();
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = message;
  document.body.append(el);
  setTimeout(() => el.remove(), 2400);
}

async function boot() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
  try {
    state.me = await client.me();
    await refreshAll();
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      const data = await client.accounts().catch(() => ({ accounts: [] }));
      state.accounts = data.accounts;
      state.me = null;
    } else {
      toast(ru.errorGeneric);
    }
  }
  render();
}

async function refreshAll() {
  const [summary, habits, checkin, plan] = await Promise.all([
    client.summary(),
    client.habits(),
    client.checkinGet(),
    client.planGet(),
  ]);
  state.summary = summary;
  state.habits = habits;
  state.checkin = checkin.checkin;
  state.plan = plan.plan;
  if (!state.advice) {
    const advice = await client.advice().catch(() => null);
    if (advice?.text) {
      state.advice = advice.text;
      if (state.me?.settings?.advice_voice) speakRu(advice.text);
    }
  }
}

function render() {
  if (!state.me) {
    app.innerHTML = loginView();
    bindLogin();
    return;
  }
  if (!state.me.user.onboarding_complete) {
    app.innerHTML = onboardingView();
    bindOnboarding();
    return;
  }
  app.innerHTML = `
    <div class="shell">
      <header class="topbar">
        <div class="brand"><strong>${ru.app}</strong><span class="account-name">${escapeHtml(state.me.user.display_name)}</span><span class="tagline">${ru.tagline}</span></div>
        <div class="who">${escapeHtml(state.me.user.display_name)}</div>
      </header>
      ${state.me.demo_ai ? `<div class="banner">${ru.demoBanner}</div>` : ""}
      <nav class="nav">
        ${navBtn("today", ru.today)}
        ${navBtn("workouts", ru.workouts)}
        ${navBtn("progress", ru.progress)}
        ${navBtn("profile", ru.profile)}
      </nav>
      <main>${view()}</main>
    </div>
    ${sheetView()}
  `;
  bindShell();
}

function navBtn(tab: Tab, label: string) {
  return `<button data-tab="${tab}" class="${state.tab === tab ? "on" : ""}">${label}</button>`;
}

function view() {
  if (state.tab === "workouts") return workoutsView();
  if (state.tab === "progress") return progressView();
  if (state.tab === "profile") return profileView();
  return todayView();
}

function loginView() {
  const accounts = state.accounts.length
    ? state.accounts
    : [
        { username: "valerii", display_name: "Валерий" },
        { username: "user2", display_name: "Второй пользователь" },
      ];
  return `
    <div class="login">
      <form class="card login-card stack" id="login-form">
        <div class="brand"><strong>${ru.app}</strong><span>${ru.loginHint}</span></div>
        <h2>${ru.loginTitle}</h2>
        ${accounts
          .map(
            (acc) =>
              `<button type="button" class="account ${state.selectedUser === acc.username ? "on" : ""}" data-user="${acc.username}">${escapeHtml(acc.display_name)}<div class="muted">@${escapeHtml(acc.username)}</div></button>`,
          )
          .join("")}
        <input class="visually-hidden" type="text" name="username" autocomplete="username" value="${escapeHtml(state.selectedUser)}" tabindex="-1" aria-hidden="true" />
        <label>${ru.password}<input class="field" type="password" name="pin" autocomplete="current-password" maxlength="${PASSWORD_MAX_LENGTH}" spellcheck="false" autocapitalize="off" autocorrect="off" /></label>
        <button class="btn block" type="submit">${ru.enter}</button>
      </form>
    </div>
  `;
}

function onboardingView() {
  return `
    <div class="login">
      <form class="card login-card stack" id="onboard-form">
        <h2>${ru.onboardingTitle}</h2>
        <p class="muted">Пара цифр — и можно записывать еду. Потом всё можно поменять.</p>
        <label>Имя<input class="field" name="display_name" value="${escapeHtml(state.me.user.display_name)}" /></label>
        <label>Рост, см<input class="field" name="height_cm" inputmode="decimal" /></label>
        <label>Вес, кг<input class="field" name="weight_kg" inputmode="decimal" /></label>
        <label>Год рождения<input class="field" name="birth_year" inputmode="numeric" /></label>
        <label>Калории<input class="field" name="kcal_target" value="1800" /></label>
        <label>Белок, г<input class="field" name="protein_g" value="120" /></label>
        <button class="btn block" type="submit">Поехали</button>
      </form>
    </div>
  `;
}

function todayView() {
  const s = state.summary;
  if (!s) return `<div class="card">${ru.loading}</div>`;
  const eaten = s.eaten.kcal;
  const target = s.targets.kcal;
  const ring = pct(eaten, target);
  const meals = ["breakfast", "lunch", "dinner", "snack"]
    .map((type) => mealGroup(type, s.meals.filter((m: any) => m.meal_type === type)))
    .join("");
  const habits = state.habits;
  return `
    <div class="bento">
      <section class="card span-7">
        <div class="spread"><h2>${ru.today}</h2><span class="muted">${ruDate(s.date)}${s.holiday_mode ? " · праздники" : ""}</span></div>
        <div class="kcal-wrap">
          <div class="ring" style="--p:${ring}"><div><strong>${n0(s.remaining.kcal)}</strong><span class="muted">${ru.remaining}</span></div></div>
          <div>
            <div class="spread"><span>${ru.eaten}</span><strong>${n0(eaten)} / ${n0(target)} ${ru.kcal}</strong></div>
            <div class="macros">
              ${macro(ru.protein, s.eaten.protein_g, s.targets.protein_g, "p")}
              ${macro(ru.fat, s.eaten.fat_g, s.targets.fat_g, "f")}
              ${macro(ru.carbs, s.eaten.carbs_g, s.targets.carbs_g, "c")}
            </div>
          </div>
        </div>
      </section>
      <section class="card span-5">
        <h3>Записать еду</h3>
        <div class="capture">
          <button class="tile-btn photo" data-open="photo">${ru.photo}<small>тарелка</small></button>
          <button class="tile-btn voice" data-open="voice">${ru.voice}<small>по-русски</small></button>
          <button class="tile-btn text" data-open="text">${ru.text}<small>фраза</small></button>
        </div>
      </section>
      <section class="card span-7">
        <div class="spread"><h3>Дневник</h3><span class="muted" data-day-kcal>${kbjuLine(s.eaten)}</span></div>
        ${s.meals.length ? meals : `<p class="muted">${ru.emptyMeals}</p>`}
      </section>
      <section class="card span-5 stack">
        <h3>${ru.checkin}</h3>
        <p class="muted">${state.checkin ? "Чек-ин уже есть, можно обновить." : ru.checkinHint}</p>
        ${checkinForm()}
      </section>
      <section class="card span-4 stack">
        <h3>${ru.weight} и ${ru.steps.toLowerCase()}</h3>
        <form id="weight-form" class="row"><input class="field" name="weight" inputmode="decimal" placeholder="${s.weight_kg ?? state.me.user.weight_kg ?? "кг"}" /><button class="btn secondary">${ru.save}</button></form>
        <form id="steps-form" class="row"><input class="field" name="steps" inputmode="numeric" placeholder="${s.steps ?? "шаги"}" /><button class="btn secondary">${ru.save}</button></form>
        <p class="muted">Цель шагов: ${n0(s.targets.steps_goal_min)}–${n0(s.targets.steps_goal_max)}</p>
      </section>
      <section class="card span-4">
        <h3>Ритм</h3>
        <div class="streaks">
          <div class="streak"><strong>${habits?.logging_streak ?? 0}</strong>${ru.streakLog}</div>
          <div class="streak"><strong>${habits?.protein_streak ?? 0}</strong>${ru.streakProtein}</div>
          <div class="streak"><strong>${habits?.activity_streak ?? 0}</strong>${ru.streakMove}</div>
        </div>
        <div class="habit-ring" style="margin-top:10px">
          ${habitDot("Еда", habits?.ring?.meals)}
          ${habitDot("Белок", habits?.ring?.protein)}
          ${habitDot("Ход", habits?.ring?.activity)}
          ${habitDot("Чек-ин", habits?.ring?.checkin)}
        </div>
        <p class="muted" style="margin-top:10px">${escapeHtml(habits?.cheer || "")}</p>
      </section>
      <section class="card span-4 stack">
        <h3>${ru.coach}</h3>
        <p>${escapeHtml(state.advice || "Сейчас соберу короткий совет.")}</p>
        <button class="btn secondary" id="refresh-advice">Обновить совет</button>
        <button class="btn ghost" data-tab="workouts">Открыть план движения</button>
      </section>
      <section class="card span-12">
        <h3>${ru.missions}</h3>
        ${(habits?.missions || []).map((m: any) => `<div>${m.done ? "●" : "○"} ${escapeHtml(m.title)}</div>`).join("")}
        <div style="margin-top:10px">${(habits?.badges || []).map((b: any) => `<span class="badge ${b.earned ? "on" : ""}">${escapeHtml(b.title)}</span>`).join("")}</div>
      </section>
    </div>
  `;
}

function habitDot(label: string, on: boolean) {
  return `<div class="habit-dot ${on ? "on" : ""}">${label}</div>`;
}

function macro(label: string, value: number, target: number, cls: string) {
  return `<div class="macro"><label><span>${label}</span><span>${n1(value)} / ${n0(target)} г</span></label><div class="bar ${cls}"><i style="width:${pct(value, target)}%"></i></div></div>`;
}

function sourceBadge(source: string) {
  const label = source === "label" ? ru.sourceLabel : ru.sourceEstimated;
  return `<span class="source-badge ${source === "label" ? "label" : ""}">${label}</span>`;
}

function kbjuLine(item: { kcal: number; protein_g: number; fat_g: number; carbs_g: number }) {
  return `${n0(item.kcal)}\u00a0ккал · Б\u00a0${n1(item.protein_g)} · Ж\u00a0${n1(item.fat_g)} · У\u00a0${n1(item.carbs_g)}`;
}

function gramsField(attrs: string, value: number | string) {
  return `<label class="grams-wrap"><input class="grams-input" ${attrs} value="${value}" inputmode="decimal" min="0.1" step="1" /><span>${ru.gramsUnit}</span></label>`;
}

function mealGroup(type: string, meals: any[]) {
  if (!meals.length) return "";
  return `<div class="meal-group">${meals
    .map((meal) => {
      const totals = roundTotals(sumItems(meal.items || []));
      const time = ruTime(meal.eaten_at);
      const confirming = state.deleteConfirmMealId === meal.id;
      return `
      <article class="meal-card">
        <div class="spread meal-card-head">
          <strong>${mealTypeLabel[type]}${time ? ` · ${time}` : ""}</strong>
          <span class="muted" data-meal-kcal="${meal.id}">${kbjuLine(totals)}</span>
        </div>
        ${meal.items
          .map(
            (item: any) => `
          <div class="meal-item">
            <div>
              <input class="name-input" data-name="${item.id}" value="${escapeHtml(capitalizeDishName(item.name || ""))}" />
              <div class="muted" data-item-macros="${item.id}">${kbjuLine(item)} ${sourceBadge(item.source)}</div>
              ${item.kcal_warning ? `<div class="warn">${ru.labelKcalWarning}</div>` : ""}
            </div>
            <div class="row">
              ${gramsField(`data-grams="${item.id}"`, item.grams)}
              <button class="btn ghost" data-del-item="${item.id}">×</button>
            </div>
          </div>`,
          )
          .join("")}
        <button class="btn ${confirming ? "danger" : "ghost"}" data-del-meal="${meal.id}">${confirming ? ru.deleteMealConfirm : "Удалить приём"}</button>
      </article>`;
    })
    .join("")}</div>`;
}

function checkinForm() {
  const c = state.checkin || { energy: 3, mood: 3, sleep_hours: 7, sleep_quality: 3, soreness: 2, notes: "" };
  return `
    <form id="checkin-form" class="stack">
      <div><div class="muted">${ru.energy}</div><div class="scores">${scores("energy", c.energy)}</div></div>
      <div><div class="muted">${ru.mood}</div><div class="scores">${scores("mood", c.mood)}</div></div>
      <div class="row">
        <label style="flex:1">${ru.sleep}<input class="field" name="sleep_hours" value="${c.sleep_hours ?? ""}" inputmode="decimal" /></label>
        <label style="flex:1">${ru.soreness}<input class="field" name="soreness" value="${c.soreness ?? ""}" inputmode="numeric" /></label>
      </div>
      <input type="hidden" name="energy" value="${c.energy}" />
      <input type="hidden" name="mood" value="${c.mood}" />
      <button class="btn block" type="submit">Отметить</button>
    </form>
  `;
}

function scores(name: string, value: number) {
  return [1, 2, 3, 4, 5]
    .map((n) => `<button type="button" class="score ${Number(value) === n ? "on" : ""}" data-score="${name}" data-value="${n}">${n}</button>`)
    .join("");
}

function workoutsView() {
  const plan = state.plan;
  return `
    <div class="bento">
      <section class="card span-12 stack">
        <div class="spread"><h2>${ru.workouts}</h2><button class="btn" id="make-plan">${ru.generatePlan}</button></div>
        <p class="muted">${plan ? escapeHtml(plan.summary) : "Плана ещё нет. Соберём его по еде, шагам и самочувствию."}</p>
      </section>
      ${
        plan
          ? plan.days
              .map((day: any) => {
                const logs = (plan.logs || []).filter((l: any) => l.date === day.date);
                return `<section class="card span-6"><div class="spread"><h3>${escapeHtml(day.weekday)} · ${escapeHtml(day.focus)}</h3><span class="muted">${ruDate(day.date)}</span></div>
                ${logs
                  .map(
                    (log: any) => `<div class="session ${log.completed ? "done" : ""}"><div><strong>${log.completed ? "✓ " : ""}${escapeHtml(log.title)}</strong><div class="muted">${log.duration_min || "?"} мин · ${escapeHtml(log.notes || "")}</div></div>
                    <button class="btn ${log.completed ? "secondary" : ""}" data-workout="${log.id}" data-done="${log.completed ? "0" : "1"}">${log.completed ? "Вернуть" : "Отметить"}</button></div>`,
                  )
                  .join("")}
              </section>`;
              })
              .join("")
          : `<section class="card span-12"><p class="muted">Нажми «Собрать план на неделю» — получится ходьба, мягкая сила или восстановление.</p></section>`
      }
    </div>
  `;
}

function progressView() {
  const days = state.history?.days || [];
  return `
    <div class="bento">
      <section class="card span-12">
        <div class="spread">
          <h2>${ru.progress}</h2>
          <div class="row">
            <button class="btn ${state.historyDays === 7 ? "" : "secondary"}" data-days="7">${ru.days7}</button>
            <button class="btn ${state.historyDays === 30 ? "" : "secondary"}" data-days="30">${ru.days30}</button>
          </div>
        </div>
      </section>
      <section class="card span-6"><h3>Калории и цель</h3>${chart(days, "kcal", "kcal_target", "#c45c26", "ккал", false)}</section>
      <section class="card span-6"><h3>Белок</h3>${chart(days, "protein_g", "protein_target", "#3f6b4a", "г", false)}</section>
      <section class="card span-6"><h3>Вес</h3>${chart(days, "weight_kg", null, "#c8962e", "кг", true)}</section>
      <section class="card span-6"><h3>Шаги</h3>${chart(days, "steps", null, "#1d1914", "шагов", true)}</section>
    </div>
  `;
}

function chart(days: any[], key: string, targetKey: string | null, color: string, unit: string, skipEmpty: boolean) {
  if (!days.length) return `<p class="muted">Пока мало данных.</p>`;
  const pointsRaw = days.map((d, i) => {
    const raw = d[key];
    const missing = raw == null || raw === "" || (skipEmpty && Number(raw) === 0);
    return { i, date: String(d.date), value: missing ? null : Number(raw) };
  });
  const known = pointsRaw.filter((p) => p.value != null) as Array<{ i: number; date: string; value: number }>;
  if (!known.length) return `<p class="muted">Пока нет записей за этот период.</p>`;
  if (known.length === 1) {
    return `<div class="chart-meta"><span>${ruDate(known[0].date)}</span><strong>${n1(known[0].value)} ${unit}</strong></div>
      <p class="muted">Пока одна точка. Добавь ещё дни — появится линия.</p>`;
  }
  const target = targetKey ? Number(days[days.length - 1][targetKey] || 0) : 0;
  const max = Math.max(...known.map((p) => p.value), target, 1);
  let min = 0;
  let maxValue = max;
  if (unit === "кг") {
    min = Math.min(...known.map((p) => p.value)) - 1.5;
    maxValue = Math.max(...known.map((p) => p.value), target) + 1.5;
  }
  const span = Math.max(maxValue - min, 1);
  const w = 320;
  const h = 156;
  const padX = 22;
  const padTop = 12;
  const padBottom = 28;
  const innerW = w - padX * 2;
  const innerH = h - padTop - padBottom;
  const xAt = (i: number) => padX + (days.length === 1 ? innerW / 2 : (i / (days.length - 1)) * innerW);
  const yAt = (v: number) => padTop + innerH - ((v - min) / span) * innerH;
  const line = known.map((p) => `${xAt(p.i)},${yAt(p.value)}`).join(" ");
  const dots = known.map((p) => `<circle cx="${xAt(p.i)}" cy="${yAt(p.value)}" r="3.5" fill="${color}" />`).join("");
  const targetY = target ? yAt(target) : null;
  const last = known[known.length - 1];
  const labels = [days[0], days[Math.floor((days.length - 1) / 2)], days[days.length - 1]]
    .filter((d, idx, arr) => d && arr.findIndex((x) => x.date === d.date) === idx)
    .map((d, idx, arr) => {
      const i = days.findIndex((row) => row.date === d.date);
      const anchor = idx === 0 ? "start" : idx === arr.length - 1 ? "end" : "middle";
      return `<text x="${xAt(i)}" y="${h - 8}" text-anchor="${anchor}" font-size="10" fill="#6f675c">${ruDate(d.date)}</text>`;
    })
    .join("");
  return `<div class="chart-meta"><span>${ruDate(days[0].date)} — ${ruDate(days[days.length - 1].date)}</span><strong>${n1(last.value)} ${unit}</strong></div>
  <svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="график ${unit}">
    ${targetY != null ? `<line x1="${padX}" y1="${targetY}" x2="${w - padX}" y2="${targetY}" stroke="#d9cbb3" stroke-dasharray="4 4" />` : ""}
    <polyline fill="none" stroke="${color}" stroke-width="3" points="${line}" />
    ${dots}
    ${labels}
  </svg>`;
}

function profileView() {
  const u = state.me.user;
  const s = state.me.settings;
  const p = state.healthProfile || {};
  return `
    <div class="bento">
      <form class="card span-6 stack" id="profile-form">
        <h2>${ru.profile}</h2>
        <label>Имя<input class="field" name="display_name" value="${escapeHtml(u.display_name)}" /></label>
        <label>Рост, см<input class="field" name="height_cm" value="${u.height_cm ?? ""}" /></label>
        <label>Вес, кг<input class="field" name="weight_kg" value="${u.weight_kg ?? ""}" /></label>
        <label>Год рождения<input class="field" name="birth_year" value="${u.birth_year ?? ""}" /></label>
        <button class="btn" type="submit">${ru.save}</button>
      </form>
      <form class="card span-6 stack" id="settings-form">
        <h3>Цели</h3>
        <label>Калории<input class="field" name="kcal_target" value="${s.kcal_target}" /></label>
        <label>Белок, г<input class="field" name="protein_g" value="${s.protein_g}" /></label>
        <label>Жиры, г<input class="field" name="fat_g" value="${s.fat_g}" /></label>
        <label>Углеводы, г<input class="field" name="carbs_g" value="${s.carbs_g}" /></label>
        <label>Шаги от<input class="field" name="steps_goal_min" value="${s.steps_goal_min}" /></label>
        <label>Шаги до<input class="field" name="steps_goal_max" value="${s.steps_goal_max}" /></label>
        <label>Поддержка, ккал<input class="field" name="maintenance_kcal" value="${s.maintenance_kcal}" /></label>
        <label class="row"><input type="checkbox" name="holiday_mode" ${s.holiday_mode ? "checked" : ""} /> ${ru.holiday}</label>
        <label class="row"><input type="checkbox" name="advice_voice" ${s.advice_voice ? "checked" : ""} /> ${ru.voiceTips}</label>
        <button class="btn" type="submit">${ru.save}</button>
      </form>
      <form class="card span-6 stack" id="health-form">
        <h3>${ru.healthProfile}</h3>
        <label>Уровень
          <select class="field" name="fitness_level">
            ${opt("beginner", "Новичок", p.fitness_level)}${opt("intermediate", "Средний", p.fitness_level)}${opt("advanced", "Опытный", p.fitness_level)}
          </select>
        </label>
        <label>Инвентарь
          <select class="field" name="equipment">
            ${opt("walking_only", "Только ходьба", p.equipment)}${opt("home", "Дом", p.equipment)}${opt("gym", "Зал", p.equipment)}
          </select>
        </label>
        <label>Темп
          <select class="field" name="preferred_pace">
            ${opt("gentle", "Мягкий", p.preferred_pace)}${opt("moderate", "Средний", p.preferred_pace)}${opt("steady", "Ровный", p.preferred_pace)}
          </select>
        </label>
        <label>Травмы / ограничения<input class="field" name="injuries" value="${escapeHtml(p.injuries || "")}" placeholder="колени, спина…" /></label>
        <label>Заметки<textarea class="field" name="constraints_notes" rows="2">${escapeHtml(p.constraints_notes || "")}</textarea></label>
        <label>Питание<input class="field" name="dietary_notes" value="${escapeHtml(p.dietary_notes || "")}" /></label>
        <button class="btn" type="submit">${ru.save}</button>
      </form>
      <form class="card span-6 stack" id="password-form">
        <h3>Аккаунт</h3>
        <input class="visually-hidden" type="text" name="username" autocomplete="username" value="${escapeHtml(u.username)}" tabindex="-1" aria-hidden="true" />
        <label>${ru.currentPassword}<input class="field" type="password" name="current_pin" autocomplete="current-password" maxlength="${PASSWORD_MAX_LENGTH}" spellcheck="false" autocapitalize="off" autocorrect="off" /></label>
        <label>${ru.newPassword}<input class="field" type="password" name="next_pin" autocomplete="new-password" maxlength="${PASSWORD_MAX_LENGTH}" spellcheck="false" autocapitalize="off" autocorrect="off" /></label>
        <button class="btn" type="submit">${ru.changePassword}</button>
        <button class="btn secondary" id="export-json" type="button">${ru.exportJson}</button>
        <button class="btn secondary" id="export-csv" type="button">${ru.exportCsv}</button>
        <button class="btn secondary" id="logout" type="button">${ru.logout}</button>
      </form>
    </div>
  `;
}

function opt(value: string, label: string, current: string) {
  return `<option value="${value}" ${current === value ? "selected" : ""}>${label}</option>`;
}

function sheetView() {
  if (!state.sheet) return "";
  if (state.sheet === "review") return reviewSheet();
  if (state.sheet === "photo") {
    return `<div class="sheet" data-close-sheet><div class="card stack" data-sheet-card>
      <h3>${ru.photoSheetTitle}</h3>
      <p class="muted">${ru.photoPickHint}</p>
      <div class="mode-chips">
        <button type="button" class="chip ${state.photoMode === "auto" ? "on" : ""}" data-photo-mode="auto">${ru.photoModeAuto}</button>
        <button type="button" class="chip ${state.photoMode === "plate" ? "on" : ""}" data-photo-mode="plate">${ru.photoModePlate}</button>
        <button type="button" class="chip ${state.photoMode === "label" ? "on" : ""}" data-photo-mode="label">${ru.photoModeLabel}</button>
      </div>
      <div class="photo-actions">
        <button class="btn" type="button" id="photo-camera-btn">${ru.takePhoto}</button>
        <button class="btn secondary" type="button" id="photo-gallery-btn">${ru.fromGallery}</button>
      </div>
      <input id="photo-camera" class="visually-hidden" type="file" accept="image/*" capture="environment" />
      <input id="photo-gallery" class="visually-hidden" type="file" accept="image/*" />
      <input class="field" id="photo-comment" placeholder="Комментарий, если хочется" value="${escapeHtml(state.photoComment)}" />
      <button class="btn ghost" data-close-sheet>${ru.cancel}</button>
    </div></div>`;
  }
  return `<div class="sheet" data-close-sheet><div class="card stack" data-sheet-card>
    <h3>${state.sheet === "voice" ? "Скажи, что съел" : "Напиши, что съел"}</h3>
    <textarea class="field" id="text-value" rows="4" placeholder="съел две хинкалины и лаваш">${escapeHtml(state.textValue)}</textarea>
    ${state.sheet === "voice" ? `<button class="btn secondary" id="listen">${state.listening ? ru.listening : "Говорить"}</button>` : ""}
    <button class="btn" id="text-go">${ru.analyze}</button>
    <button class="btn ghost" data-close-sheet>${ru.cancel}</button>
  </div></div>`;
}

function reviewSheet() {
  const d = state.draft;
  const badge = d.image_type ? imageTypeLabel[d.image_type] || "" : "";
  const totals = roundTotals(sumItems(d.items || []));
  return `<div class="sheet" data-close-sheet><div class="card stack" data-sheet-card>
    <div class="spread"><h3>${ru.review}</h3>${badge ? `<span class="source-badge">${escapeHtml(badge)}</span>` : ""}</div>
    ${d.demo ? `<div class="banner">${ru.demoBanner}</div>` : ""}
    <p class="muted">${escapeHtml(d.meal_guess || "")}</p>
    ${d.notes && !d.demo ? `<p class="muted">${escapeHtml(d.notes)}</p>` : ""}
    ${d.needs_clarification ? `<p>${escapeHtml(d.clarification_question || "")}</p>` : ""}
    <label>Приём<select class="field" id="meal-type">${["breakfast", "lunch", "dinner", "snack"].map((t) => `<option value="${t}" ${state.mealType === t ? "selected" : ""}>${mealTypeLabel[t]}</option>`).join("")}</select></label>
    ${(d.items || [])
      .map(
        (item: any, i: number) => `<div class="meal-item">
        <div>
          <input class="field" data-draft-name="${i}" value="${escapeHtml(item.name)}" />
          <div class="muted" data-draft-macros="${i}">${kbjuLine(item)} ${sourceBadge(item.source)} · уверенность ${Math.round((item.confidence || 0) * 100)}%</div>
          ${item.kcal_warning ? `<div class="warn">${ru.labelKcalWarning}</div>` : ""}
        </div>
        ${gramsField(`data-draft-grams="${i}"`, item.grams)}
      </div>`,
      )
      .join("")}
    <div class="muted" data-draft-total>Итого: ${kbjuLine(totals)}</div>
    <button class="btn" id="save-draft">${ru.save}</button>
    <button class="btn ghost" data-close-sheet>${ru.cancel}</button>
  </div></div>`;
}

function bindLogin() {
  app.querySelectorAll<HTMLButtonElement>("[data-user]").forEach((btn) => {
    btn.onclick = () => {
      state.selectedUser = btn.dataset.user || "valerii";
      render();
    };
  });
  app.querySelector<HTMLFormElement>("#login-form")!.onsubmit = async (event) => {
    event.preventDefault();
    const pin = new FormData(event.currentTarget as HTMLFormElement).get("pin")?.toString() || "";
    if (pin.length > PASSWORD_MAX_LENGTH) {
      toast(`Пароль: до ${PASSWORD_MAX_LENGTH} символов`);
      return;
    }
    try {
      await client.login(state.selectedUser, pin);
      state.advice = "";
      state.tab = "today";
      await boot();
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    }
  };
}

function bindOnboarding() {
  app.querySelector<HTMLFormElement>("#onboard-form")!.onsubmit = async (event) => {
    event.preventDefault();
    const fd = new FormData(event.currentTarget as HTMLFormElement);
    const height = Number(fd.get("height_cm"));
    const weight = Number(fd.get("weight_kg"));
    const birth = Number(fd.get("birth_year"));
    if (!height || !weight || !birth) {
      toast("Заполни рост, вес и год рождения.");
      return;
    }
    try {
      await client.profileSave({
        display_name: fd.get("display_name"),
        height_cm: height,
        weight_kg: weight,
        birth_year: birth,
        onboarding_complete: true,
      });
      await client.settingsSave({
        kcal_target: Number(fd.get("kcal_target")),
        protein_g: Number(fd.get("protein_g")),
      });
      await client.saveWeight(weight);
      state.me = await client.me();
      await refreshAll();
      render();
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    }
  };
}

function bindShell() {
  app.querySelectorAll<HTMLButtonElement>("[data-tab]").forEach((btn) => {
    btn.onclick = async () => {
      state.tab = (btn.dataset.tab as Tab) || "today";
      if (state.tab === "progress") state.history = await client.history(state.historyDays);
      if (state.tab === "profile") state.healthProfile = (await client.healthProfile()).profile;
      if (state.tab === "workouts") state.plan = (await client.planGet()).plan;
      render();
    };
  });
  app.querySelectorAll<HTMLButtonElement>("[data-open]").forEach((btn) => {
    btn.onclick = () => {
      state.sheet = btn.dataset.open as typeof state.sheet;
      render();
    };
  });
  app.querySelectorAll<HTMLElement>("[data-close-sheet]").forEach((el) => {
    el.addEventListener("click", (event) => {
      if (event.target === el || (event.target as HTMLElement).dataset.closeSheet != null) {
        state.sheet = null;
        render();
      }
    });
  });
  app.querySelector("[data-sheet-card]")?.addEventListener("click", (event) => event.stopPropagation());

  app.querySelectorAll<HTMLButtonElement>("[data-photo-mode]").forEach((btn) => {
    btn.onclick = () => {
      state.photoComment = app.querySelector<HTMLInputElement>("#photo-comment")?.value || state.photoComment;
      state.photoMode = (btn.dataset.photoMode as typeof state.photoMode) || "auto";
      render();
    };
  });
  const bindPhotoInput = (input: HTMLInputElement | null) => {
    if (!input) return;
    input.onchange = async () => {
      const file = input.files?.[0];
      input.value = "";
      if (!file) return;
      const invalid = validateImageFile(file);
      if (invalid) return toast(invalid);
      state.photoComment = app.querySelector<HTMLInputElement>("#photo-comment")?.value || "";
      try {
        toast("Сжимаю фото…");
        const blob = await compressImage(file);
        const draft = await client.analyzePhoto(blob, state.photoComment, state.photoMode);
        if (!canSavePhotoDraft(draft)) {
          toast(draft.reject_message || draft.notes || "Не получилось разобрать фото. Выберите другой снимок.");
          return;
        }
        state.draft = draft;
        state.sheet = "review";
        render();
      } catch (err) {
        toast(err instanceof Error ? err.message : ru.errorGeneric);
      }
    };
  };
  app.querySelector("#photo-camera-btn")?.addEventListener("click", () => {
    state.photoComment = app.querySelector<HTMLInputElement>("#photo-comment")?.value || "";
    app.querySelector<HTMLInputElement>("#photo-camera")?.click();
  });
  app.querySelector("#photo-gallery-btn")?.addEventListener("click", () => {
    state.photoComment = app.querySelector<HTMLInputElement>("#photo-comment")?.value || "";
    app.querySelector<HTMLInputElement>("#photo-gallery")?.click();
  });
  bindPhotoInput(app.querySelector<HTMLInputElement>("#photo-camera"));
  bindPhotoInput(app.querySelector<HTMLInputElement>("#photo-gallery"));

  app.querySelector("#text-go")?.addEventListener("click", async () => {
    state.textValue = app.querySelector<HTMLTextAreaElement>("#text-value")?.value || "";
    try {
      const draft = await client.analyzeText(state.textValue, state.sheet === "voice" ? "voice" : "text");
      if (!draft.items?.length) {
        toast("Не разобрал блюда. Напиши чуть конкретнее.");
        return;
      }
      state.draft = draft;
      state.sheet = "review";
      render();
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    }
  });

  app.querySelector("#listen")?.addEventListener("click", () => {
    if (!canListen()) return toast("Голос в этом браузере недоступен — напиши текстом.");
    state.listening = true;
    render();
    listenRu(
      (text) => {
        state.textValue = text;
      },
      () => {
        state.listening = false;
        render();
      },
    );
  });

  const syncDraftFromDom = () => {
    (state.draft.items || []).forEach((item: any, i: number) => {
      const name = app.querySelector<HTMLInputElement>(`[data-draft-name="${i}"]`)?.value;
      const grams = parseGrams(app.querySelector<HTMLInputElement>(`[data-draft-grams="${i}"]`)?.value || "");
      if (name) item.name = capitalizeDishName(name);
      if (grams) Object.assign(item, applyPortionMath(item, grams));
    });
  };
  app.querySelectorAll<HTMLInputElement>("[data-draft-grams]").forEach((input) => {
    const recalc = () => {
      const i = Number(input.dataset.draftGrams);
      const grams = parseGrams(input.value);
      if (!grams || !state.draft?.items?.[i]) return;
      const next = applyPortionMath(state.draft.items[i], grams);
      state.draft.items[i] = next;
      const macros = app.querySelector(`[data-draft-macros="${i}"]`);
      if (macros) macros.innerHTML = `${kbjuLine(next)} ${sourceBadge(next.source)} · уверенность ${Math.round((next.confidence || 0) * 100)}%`;
      const totals = roundTotals(sumItems(state.draft.items));
      const totalEl = app.querySelector("[data-draft-total]");
      if (totalEl) totalEl.textContent = `Итого: ${kbjuLine(totals)}`;
    };
    input.oninput = recalc;
    input.onchange = recalc;
  });
  app.querySelector("#save-draft")?.addEventListener("click", async () => {
    syncDraftFromDom();
    const items = (state.draft.items || []).map((item: any, i: number) => {
      const grams = parseGrams(app.querySelector<HTMLInputElement>(`[data-draft-grams="${i}"]`)?.value || "") || item.grams;
      const name = capitalizeDishName(app.querySelector<HTMLInputElement>(`[data-draft-name="${i}"]`)?.value || item.name);
      const scaled = applyPortionMath(item, grams);
      return {
        ...scaled,
        name,
        ai_name: item.name,
        ai_grams: item.grams,
        ai_kcal: item.kcal,
      };
    });
    if (items.some((item: any) => !(item.grams > 0))) {
      toast("Вес должен быть больше нуля");
      return;
    }
    const mealType = app.querySelector<HTMLSelectElement>("#meal-type")?.value || state.mealType;
    await client.saveMeal({
      meal_type: mealType,
      source: state.draft.source,
      raw_input: state.draft.raw_input,
      model: state.draft.model,
      items,
    });
    state.sheet = null;
    state.draft = null;
    state.advice = "";
    await refreshAll();
    render();
  });

  const findDiaryItem = (id: number) => {
    for (const meal of state.summary?.meals || []) {
      const item = (meal.items || []).find((row: any) => row.id === id);
      if (item) return { meal, item };
    }
    return null;
  };
  const refreshDiaryTotals = () => {
    const meals = state.summary?.meals || [];
    for (const meal of meals) {
      const totals = roundTotals(sumItems(meal.items || []));
      const el = app.querySelector(`[data-meal-kcal="${meal.id}"]`);
      if (el) el.textContent = kbjuLine(totals);
    }
    const day = roundTotals(sumItems(meals.flatMap((meal: any) => meal.items || [])));
    const dayEl = app.querySelector("[data-day-kcal]");
    if (dayEl) dayEl.textContent = kbjuLine(day);
  };
  app.querySelectorAll<HTMLInputElement>("[data-grams]").forEach((input) => {
    const commit = async () => {
      const grams = parseGrams(input.value);
      if (!grams) {
        toast("Вес должен быть больше нуля");
        return;
      }
      await client.patchItem(Number(input.dataset.grams), { grams });
      await refreshAll();
      render();
    };
    input.oninput = () => {
      const grams = parseGrams(input.value);
      const found = findDiaryItem(Number(input.dataset.grams));
      if (!grams || !found) return;
      Object.assign(found.item, applyPortionMath(found.item, grams));
      const macros = app.querySelector(`[data-item-macros="${found.item.id}"]`);
      if (macros) macros.innerHTML = `${kbjuLine(found.item)} ${sourceBadge(found.item.source)}`;
      refreshDiaryTotals();
      const key = String(input.dataset.grams);
      const prev = gramTimers.get(key);
      if (prev) window.clearTimeout(prev);
      gramTimers.set(
        key,
        window.setTimeout(() => {
          commit().catch(() => toast(ru.errorGeneric));
        }, 400),
      );
    };
    input.onchange = () => {
      const key = String(input.dataset.grams);
      const prev = gramTimers.get(key);
      if (prev) window.clearTimeout(prev);
      commit().catch(() => toast(ru.errorGeneric));
    };
  });
  app.querySelectorAll<HTMLInputElement>("[data-name]").forEach((input) => {
    input.onchange = async () => {
      const name = capitalizeDishName(input.value);
      if (!name) return toast("Название не должно быть пустым");
      input.value = name;
      await client.patchItem(Number(input.dataset.name), { name });
      await refreshAll();
      render();
    };
  });
  app.querySelectorAll<HTMLButtonElement>("[data-del-item]").forEach((btn) => {
    btn.onclick = async () => {
      await client.deleteItem(Number(btn.dataset.delItem));
      await refreshAll();
      render();
    };
  });
  app.querySelectorAll<HTMLButtonElement>("[data-del-meal]").forEach((btn) => {
    btn.onclick = async () => {
      const id = Number(btn.dataset.delMeal);
      if (state.deleteConfirmMealId !== id) {
        state.deleteConfirmMealId = id;
        render();
        window.setTimeout(() => {
          if (state.deleteConfirmMealId === id) {
            state.deleteConfirmMealId = null;
            if (state.tab === "today") render();
          }
        }, 5000);
        return;
      }
      state.deleteConfirmMealId = null;
      await client.deleteMeal(id, state.summary.date);
      await refreshAll();
      render();
    };
  });

  app.querySelector<HTMLFormElement>("#weight-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const value = Number(new FormData(event.currentTarget as HTMLFormElement).get("weight"));
    await client.saveWeight(value);
    await refreshAll();
    render();
  });
  app.querySelector<HTMLFormElement>("#steps-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const value = Number(new FormData(event.currentTarget as HTMLFormElement).get("steps"));
    await client.saveSteps(value);
    await refreshAll();
    render();
  });

  app.querySelectorAll<HTMLButtonElement>("[data-score]").forEach((btn) => {
    btn.onclick = () => {
      const form = app.querySelector<HTMLFormElement>("#checkin-form");
      const field = form?.querySelector<HTMLInputElement>(`input[name="${btn.dataset.score}"]`);
      if (field) field.value = btn.dataset.value || "3";
      form?.querySelectorAll(`[data-score="${btn.dataset.score}"]`).forEach((el) => el.classList.remove("on"));
      btn.classList.add("on");
    };
  });
  app.querySelector<HTMLFormElement>("#checkin-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const fd = new FormData(event.currentTarget as HTMLFormElement);
    await client.checkinSave({
      energy: Number(fd.get("energy")),
      mood: Number(fd.get("mood")),
      sleep_hours: fd.get("sleep_hours") ? Number(fd.get("sleep_hours")) : null,
      soreness: fd.get("soreness") ? Number(fd.get("soreness")) : null,
    });
    state.advice = "";
    await refreshAll();
    toast("Записал. План можно подстроить.");
    render();
  });

  app.querySelector("#refresh-advice")?.addEventListener("click", async () => {
    const advice = await client.advice();
    state.advice = advice.text;
    if (state.me.settings.advice_voice) speakRu(advice.text);
    render();
  });
  app.querySelector("#make-plan")?.addEventListener("click", async () => {
    const result = await client.planMake();
    state.plan = result.plan;
    toast(result.demo ? "План собран в демо-режиме" : "План обновлён");
    render();
  });
  app.querySelectorAll<HTMLButtonElement>("[data-workout]").forEach((btn) => {
    btn.onclick = async () => {
      await client.completeWorkout(Number(btn.dataset.workout), btn.dataset.done === "1");
      state.plan = (await client.planGet()).plan;
      state.habits = await client.habits();
      render();
    };
  });
  app.querySelectorAll<HTMLButtonElement>("[data-days]").forEach((btn) => {
    btn.onclick = async () => {
      state.historyDays = Number(btn.dataset.days) as 7 | 30;
      state.history = await client.history(state.historyDays);
      render();
    };
  });

  app.querySelector<HTMLFormElement>("#profile-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const fd = new FormData(event.currentTarget as HTMLFormElement);
    const height = Number(fd.get("height_cm"));
    const weight = Number(fd.get("weight_kg"));
    if (!height || !weight) {
      toast(!height ? "Укажи рост." : "Укажи вес.");
      return;
    }
    try {
      await client.profileSave({
        display_name: fd.get("display_name"),
        height_cm: height,
        weight_kg: weight,
        birth_year: Number(fd.get("birth_year")),
        onboarding_complete: true,
      });
      state.me = await client.me();
      toast("Профиль сохранён");
      render();
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    }
  });
  app.querySelector<HTMLFormElement>("#settings-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const fd = new FormData(form);
    try {
      await client.settingsSave({
        kcal_target: Number(fd.get("kcal_target")),
        protein_g: Number(fd.get("protein_g")),
        fat_g: Number(fd.get("fat_g")),
        carbs_g: Number(fd.get("carbs_g")),
        steps_goal_min: Number(fd.get("steps_goal_min")),
        steps_goal_max: Number(fd.get("steps_goal_max")),
        maintenance_kcal: Number(fd.get("maintenance_kcal")),
        holiday_mode: form.querySelector<HTMLInputElement>("[name=holiday_mode]")?.checked,
        advice_voice: form.querySelector<HTMLInputElement>("[name=advice_voice]")?.checked,
      });
      state.me = await client.me();
      await refreshAll();
      toast("Цели сохранены");
      render();
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    }
  });
  app.querySelector<HTMLFormElement>("#health-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const fd = new FormData(event.currentTarget as HTMLFormElement);
    try {
      const saved = await client.saveHealthProfile({
        fitness_level: fd.get("fitness_level"),
        equipment: fd.get("equipment"),
        preferred_pace: fd.get("preferred_pace"),
        injuries: fd.get("injuries"),
        constraints_notes: fd.get("constraints_notes"),
        dietary_notes: fd.get("dietary_notes"),
      });
      state.healthProfile = (saved as { profile: unknown }).profile;
      toast("Профиль здоровья сохранён");
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    }
  });
  app.querySelector<HTMLFormElement>("#password-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const fd = new FormData(form);
    const current = fd.get("current_pin")?.toString() || "";
    const next = fd.get("next_pin")?.toString() || "";
    if (!current || !next) {
      toast("Укажите текущий и новый пароль");
      return;
    }
    try {
      await client.pinSave(current, next);
      toast(ru.passwordSaved);
      form.reset();
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    }
  });
  app.querySelector("#logout")?.addEventListener("click", async () => {
    await client.logout();
    state.me = null;
    state.advice = "";
    state.tab = "today";
    await boot();
  });
  app.querySelector("#export-json")?.addEventListener("click", () => downloadExport("json"));
  app.querySelector("#export-csv")?.addEventListener("click", () => downloadExport("csv"));
}

async function downloadExport(format: "json" | "csv") {
  const response = await fetch(`/api/export?format=${format}`, { credentials: "include" });
  if (!response.ok) {
    toast("Не получилось выгрузить данные");
    return;
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = format === "csv" ? "smartcal.csv" : "smartcal.json";
  a.click();
  URL.revokeObjectURL(url);
}

boot();
