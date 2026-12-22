import { escapeHtml, n0, n1, pct, ruDate, ruTime } from "../format";
import { icons } from "../icons";
import { cyclePhaseLabel, mealTypeLabel, ru } from "../i18n/ru";
import { addDaysIso, capitalizeDishName, energyDensity, proteinDensity, roundTotals, sumItems } from "../../shared/nutrition";
import { computeCycleStatus } from "../../shared/cycle";
import { effectiveStepGoal } from "../../shared/exercises";
import { suggestTopUps } from "../../shared/foods";
import { getUiVisual } from "../../shared/visuals";

const SHORT_WD = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];

function dayChipLabel(iso: string): { wd: string; num: number } {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return { wd: SHORT_WD[dt.getUTCDay()], num: d };
}

export function todayView(state: {
  me: any;
  summary: any;
  habits: any;
  checkin: any;
  advice: string;
  adviceLoading: boolean;
  adviceCached: boolean;
  deleteConfirmMealId: number | null;
  selectedDate: string;
  healthProfile?: any;
  uiVisualSeed?: number;
}) {
  const s = state.summary;
  if (!s) {
    return `<div class="bento"><section class="card span-12 skeleton-card"><div class="skel skel-lg"></div><div class="skel skel-md"></div></section></div>`;
  }

  const settings = state.me?.settings || {};
  const eaten = s.eaten.kcal;
  const target = s.targets.kcal;
  const goalMode = settings.goal_mode || "lose";
  const ringPct = pct(eaten, target);
  const remKcal = s.remaining.kcal;
  const kcalOverThreshold = goalMode === "gain" ? target * 1.1 : target;
  const over = eaten > kcalOverThreshold;
  const kcalOverAmt = Math.max(0, Math.round(eaten - target));
  const todayIso = s.today || state.selectedDate;
  const activeDate = s.date || state.selectedDate;
  const daysSet = new Set<string>(s.days_with_meals || []);

  // Build 7-day date strip anchored around activeDate (or ending at todayIso if activeDate is near today)
  const endStrip = activeDate > todayIso ? activeDate : todayIso;
  const stripEnd = addDaysIso(activeDate, 6) < todayIso ? addDaysIso(activeDate, 3) : endStrip;
  const stripDates = Array.from({ length: 7 }, (_, i) => addDaysIso(stripEnd, i - 6));

  // Strict chronological sorting by eaten_at
  const sortedMeals = [...(s.meals || [])].sort(
    (a: any, b: any) => new Date(a.eaten_at).getTime() - new Date(b.eaten_at).getTime(),
  );

  const habits = state.habits;
  const waterGoal = s.targets.water_goal_ml || settings.water_goal_ml || 2000;
  const waterMl = Number(s.water_ml || 0);
  const waterPct = pct(waterMl, waterGoal);

  const ringRadius = 52;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringOffset = ringCirc * (1 - Math.min(100, Math.max(0, ringPct)) / 100);

  return `
    <div class="bento anim-in">
      <!-- Compact Date Navigation Strip -->
      <section class="span-12 date-strip-card">
        <button type="button" class="icon-btn" data-shift-date="-1" aria-label="Предыдущий день">${icons.chevronLeft(18)}</button>
        <div class="date-strip">
          ${stripDates
            .map((iso) => {
              const { wd, num } = dayChipLabel(iso);
              const isSelected = iso === activeDate;
              const isToday = iso === todayIso;
              const hasMeals = daysSet.has(iso);
              return `
                <button type="button" class="date-chip ${isSelected ? "on" : ""} ${isToday ? "today" : ""}" data-pick-date="${iso}">
                  <small>${wd}</small>
                  <strong>${num}</strong>
                  <i class="${hasMeals ? "dot on" : "dot"}"></i>
                </button>`;
            })
            .join("")}
        </div>
        <button type="button" class="icon-btn" data-shift-date="1" aria-label="Следующий день" ${activeDate >= todayIso ? "disabled" : ""}>${icons.chevronRight(18)}</button>
        <label class="icon-btn date-picker-btn" aria-label="Выбрать любую дату">
          ${icons.calendar(17)}
          <input type="date" id="date-calendar-input" value="${activeDate}" max="${todayIso}" />
        </label>
      </section>

      ${
        !s.is_today
          ? `<div class="span-12 viewing-past-bar">
               <span>Просмотр: <strong>${ruDate(activeDate)}</strong></span>
               <button type="button" class="btn sm secondary" data-pick-date="${todayIso}">Вернуться к сегодня</button>
             </div>`
          : ""
      }

      <!-- Hero Card: Calorie Ring + Macros -->
      <section class="card span-7 hero-card">
        <div class="spread wrap-gap">
          <div>
            <h2>${s.is_today ? ru.today : ruDate(activeDate)}</h2>
            <p class="muted" style="white-space:nowrap">${s.holiday_mode ? "Режим поддержки (праздники)" : `Цель ${n0(target)} ккал`}</p>
          </div>
          <div class="row wrap-gap">
            ${
              settings.module_medical && String(state.healthProfile?.medical_conditions || "").trim()
                ? `<div class="segmented" role="group" aria-label="Состояние здоровья">
                     <button type="button" class="${settings.health_state !== "flare" ? "on" : ""}" data-health-state="calm">${ru.calmState}</button>
                     <button type="button" class="${settings.health_state === "flare" ? "on" : ""}" data-health-state="flare">${ru.flareState}</button>
                   </div>`
                : ""
            }
            ${
              s.remaining.protein_g > 15
                ? `<button type="button" class="chip accent-chip" data-open="boosters">${icons.sparkle(14)}<span>${escapeHtml(suggestTopUps(s.remaining, settings.goal_mode || "lose", state.healthProfile, null, settings.health_state || "calm").title)}</span></button>`
                : ""
            }
          </div>
        </div>
        <div class="kcal-hero-grid">
          <div class="svg-ring-wrap">
            <svg viewBox="0 0 128 128" class="svg-ring" aria-label="Прогресс калорий">
              <circle cx="64" cy="64" r="${ringRadius}" class="svg-ring-track" />
              <circle cx="64" cy="64" r="${ringRadius}" class="svg-ring-bar ${over ? "over" : ""}"
                stroke-dasharray="${ringCirc.toFixed(1)}"
                stroke-dashoffset="${ringOffset.toFixed(1)}" />
            </svg>
            <div class="svg-ring-center">
              <strong class="tnum">${n0(over ? kcalOverAmt : Math.abs(remKcal))}</strong>
              <span>${over ? "перебор" : remKcal < 0 ? "профицит" : ru.remaining}</span>
            </div>
          </div>
          <div class="macros">
            <div class="spread eaten-line">
              <span class="muted">${ru.eaten}</span>
              <strong class="tnum">${n0(eaten)} / ${n0(target)} ${ru.kcal}${over ? `<span class="over-tag">перебор +${n0(kcalOverAmt)}</span>` : ""}</strong>
            </div>
            ${macroBar(ru.protein, s.eaten.protein_g, s.targets.protein_g, "p", false)}
            ${macroBar(ru.fat, s.eaten.fat_g, s.targets.fat_g, "f", true)}
            ${macroBar(ru.carbs, s.eaten.carbs_g, s.targets.carbs_g, "c", true)}
          </div>
        </div>
      </section>

      <!-- Quick Capture Bento Tile -->
      <section class="card span-5 capture-card">
        <div class="spread">
          <h3>Добавить еду</h3>
          <button type="button" class="chip" data-open="favorites">${icons.star(14)}<span>${ru.favorites}</span></button>
        </div>
        <div class="capture-grid-2x2">
          <label class="tile-btn primary-tile">
            <input id="quick-gallery-input" class="visually-hidden" type="file" accept="image/*" />
            ${icons.gallery(22)}
            <strong>${ru.gallery}</strong>
            <small>выбрать снимок</small>
          </label>
          <label class="tile-btn photo-tile">
            <input id="quick-camera-input" class="visually-hidden" type="file" accept="image/*" capture="environment" />
            ${icons.camera(22)}
            <strong>${ru.photo}</strong>
            <small>снять тарелку</small>
          </label>
          <button type="button" class="tile-btn voice-tile" data-open="voice">
            ${icons.mic(22)}
            <strong>${ru.voice}</strong>
            <small>продиктовать</small>
          </button>
          <button type="button" class="tile-btn text-tile" data-open="text">
            ${icons.text(22)}
            <strong>${ru.text}</strong>
            <small>написать</small>
          </button>
        </div>
      </section>

      <!-- Compact 2x2 Utility Row -->
      ${
        settings.module_water !== false
          ? `<section class="card span-4 water-card">
               <div class="spread">
                 <h3 class="row">${icons.droplet(18)}<span>${ru.water}</span></h3>
                 <strong class="tnum">${n0(waterMl)} / ${n0(waterGoal)} мл</strong>
               </div>
               <div class="bar water"><i style="width:${waterPct}%"></i></div>
               <div class="quick-row">
                 <button type="button" class="chip" data-water-add="200">+200</button>
                 <button type="button" class="chip" data-water-add="350">+350</button>
                 <button type="button" class="chip" data-water-add="500">+500</button>
                 ${waterMl > 0 ? `<button type="button" class="chip ghost-chip" data-water-add="-200">−200</button>` : ""}
               </div>
             </section>`
          : ""
      }

      <section class="card span-4 stack">
        <div class="spread">
          <h3 class="row">${icons.steps(18)}<span>${ru.weight} и шаги</span></h3>
          ${(() => {
            const eff = effectiveStepGoal(s.targets.steps_goal_min, s.targets.steps_goal_max, state.me?.settings?.health_state);
            return `<span class="muted tnum">${eff.isFlare ? "щадящая цель" : "цель"} ${eff.label}</span>`;
          })()}
        </div>
        <form id="weight-form" class="unit-form">
          <div class="unit-input">
            <input class="field" name="weight" inputmode="decimal" value="${s.weight_kg ?? ""}" placeholder="${state.me.user.weight_kg ?? "70"}" />
            <span class="unit-suffix">кг</span>
          </div>
          <button class="btn sm secondary" type="submit">${ru.save}</button>
        </form>
        <form id="steps-form" class="unit-form">
          <div class="unit-input">
            <input class="field" name="steps" inputmode="numeric" value="${s.steps ?? ""}" placeholder="шаги" />
            <span class="unit-suffix">шаг.</span>
          </div>
          <button class="btn sm secondary" type="submit">${ru.save}</button>
        </form>
      </section>

      ${
        settings.module_cycle
          ? (() => {
              const autoCycle = computeCycleStatus(settings.cycle_last_start, settings.cycle_length, activeDate);
              return `<section class="card span-4 cycle-card stack">
               <div class="spread wrap-gap">
                 <h3 class="row">${icons.moon(18)}<span>Цикл и баланс</span></h3>
                 <span class="muted tiny">${
                   autoCycle
                     ? `День ${autoCycle.day} из ${autoCycle.cycleLength} · ${escapeHtml(autoCycle.phaseLabel)}`
                     : escapeHtml(cyclePhaseLabel[s.cycle?.phase || "unknown"])
                 }</span>
               </div>
               <div class="row wrap-gap">
                 <button type="button" class="btn sm secondary" id="cycle-start-today-btn">Начались сегодня</button>
                 <label class="row tiny" style="gap:6px;cursor:pointer">
                   <input type="checkbox" id="cycle-hide-tips-chk" ${settings.cycle_hide_tips ? "checked" : ""} />
                   <span>Скрыть подсказки по фазам</span>
                 </label>
               </div>
               <div class="row-grid-2">
                 <label class="field-label"><span>Дата начала</span>
                   <input class="field sm-f" type="date" id="cycle-last-start-input" value="${escapeHtml(settings.cycle_last_start || "")}" max="${todayIso}" />
                 </label>
                 <label class="field-label"><span>Длина, дн.</span>
                   <input class="field sm-f tnum" type="number" id="cycle-length-input" min="21" max="40" value="${settings.cycle_length || 28}" />
                 </label>
               </div>
               <label class="field-label"><span>Или укажи текущий день цикла</span>
                 <div class="row" style="gap:6px">
                   <input class="field sm-f tnum" type="number" id="cycle-day-quick-input" min="1" max="40" placeholder="${autoCycle ? String(autoCycle.day) : "1"}" />
                   <button type="button" class="btn sm ghost" id="cycle-day-apply-btn">Задать</button>
                 </div>
               </label>
               ${
                 autoCycle && !settings.cycle_hide_tips
                   ? `<p class="muted tiny">${escapeHtml(autoCycle.tip)}</p>`
                   : ""
               }
             </section>`;
            })()
          : ""
      }

      <!-- Check-in Card -->
      <section class="card span-6 stack">
        <div class="spread">
          <h3 class="row">${icons.heart(18)}<span>${ru.checkin}</span></h3>
          ${state.checkin ? `<span class="status-pill ok">Отмечено</span>` : ""}
        </div>
        ${checkinForm(state.checkin, s)}
      </section>

      <!-- Coach Card (toggleable) -->
      ${
        settings.module_coach !== false
          ? `<section class="card span-6 stack coach-card">
               <div class="spread">
                 <h3 class="row">${icons.sparkle(18)}<span>${ru.coach}</span></h3>
                 ${state.adviceCached ? `<span class="muted tiny">совет на сегодня</span>` : ""}
               </div>
               ${
                 state.adviceLoading
                   ? `<div class="stack"><div class="skel skel-md"></div><div class="skel skel-sm"></div></div>`
                   : `<p class="coach-text">${escapeHtml(
                       state.advice || "Нажми «Обновить совет» - подберу подсказку по съеденному за день, остатку БЖУ и самочувствию.",
                     )}</p>`
               }
               <div class="row wrap-gap">
                 <button type="button" class="btn secondary sm" id="refresh-advice">${icons.refresh(15)}<span>Обновить совет</span></button>
                 <button type="button" class="btn ghost sm" data-open="coach_chat">${icons.chat(15)}<span>Обсудить с коучем</span></button>
                 ${
                   settings.module_workouts !== false
                     ? `<button type="button" class="btn ghost sm" data-tab="workouts">План движения</button>`
                     : ""
                 }
               </div>
             </section>`
          : ""
      }

      <!-- Diary Timeline -->
      <section class="card span-12">
        <div class="spread wrap-gap">
          <h3>Дневник питания</h3>
          <span class="muted tnum" data-day-kcal>${kbjuLine(s.eaten)}</span>
        </div>
        ${
          sortedMeals.length
            ? `<div class="meal-timeline">${sortedMeals.map((m: any) => mealCard(m, s.is_today, state.deleteConfirmMealId)).join("")}</div>`
            : `<div class="empty-diary">
                 <img src="${getUiVisual("empty-plate", state.me?.user?.sex, state.uiVisualSeed)}" alt="" class="empty-visual" width="220" height="165" />
                 <p class="muted">${ru.emptyMeals}</p>
               </div>`
        }
      </section>

      <!-- Missions & Streaks (toggleable) -->
      ${
        settings.module_missions !== false && habits
          ? `<section class="card span-12 stack">
               <div class="spread wrap-gap">
                 <h3>Ритм и миссии дня</h3>
                 <span class="muted tiny">Серия белка засчитывается от ${habits.protein_threshold_pct ?? 85}% цели</span>
               </div>
               <div class="streaks">
                 <div class="streak"><strong class="tnum">${habits.logging_streak ?? 0}</strong><span>${ru.streakLog}</span></div>
                 <div class="streak"><strong class="tnum">${habits.protein_streak ?? 0}</strong><span>${ru.streakProtein}</span></div>
                 <div class="streak"><strong class="tnum">${habits.activity_streak ?? 0}</strong><span>${ru.streakMove}</span></div>
               </div>
               <div class="habit-ring">
                 ${habitDot("Еда", habits.ring?.meals)}
                 ${habitDot("Белок", habits.ring?.protein)}
                 ${habitDot("Шаги", habits.ring?.activity)}
                 ${habitDot("Самочувствие", habits.ring?.checkin)}
               </div>
               <div class="missions-list">
                 ${(habits.missions || [])
                   .map(
                     (m: any) =>
                       `<div class="mission-row ${m.done ? "done" : ""}">${m.done ? icons.checkCircle(18) : icons.circle(18)}<span>${escapeHtml(m.title)}</span></div>`,
                   )
                   .join("")}
               </div>
               <div class="badges-wrap">
                 ${(habits.badges || [])
                   .map((b: any) => `<span class="badge ${b.earned ? "on" : ""}" title="${escapeHtml(b.hint)}">${escapeHtml(b.title)}</span>`)
                   .join("")}
               </div>
             </section>`
          : ""
      }
    </div>
  `;
}

function habitDot(label: string, on: boolean) {
  return `<div class="habit-dot ${on ? "on" : ""}">${on ? icons.check(14) : ""}<span>${label}</span></div>`;
}

function macroBar(label: string, value: number, target: number, cls: string, markOver = false) {
  const realPct = target > 0 ? Math.round((value / target) * 100) : 0;
  const isOver = markOver && target > 0 && value > target;
  const overAmt = isOver ? Math.round((value - target) * 10) / 10 : 0;
  return `
    <div class="macro ${isOver ? "over" : ""}">
      <div class="macro-head">
        <span>${label}${isOver ? `<span class="over-tag">перебор +${n1(overAmt)} г</span>` : ""}</span>
        <span class="tnum">${n1(value)} / ${n0(target)} г (${realPct}%)</span>
      </div>
      <div class="bar ${isOver ? "over" : cls}"><i style="width:${Math.min(100, Math.max(0, realPct))}%"></i></div>
    </div>`;
}

export function sourceBadge(source: string) {
  const cls = source === "label" ? "label" : source === "catalog" ? "catalog" : "";
  const label = source === "label" ? ru.sourceLabel : source === "catalog" ? ru.sourceCatalog : ru.sourceEstimated;
  return `<span class="source-badge ${cls}">${label}</span>`;
}

export function kbjuLine(item: { kcal: number; protein_g: number; fat_g: number; carbs_g: number }) {
  return `${n0(item.kcal)}\u00a0ккал · Б\u00a0${n1(item.protein_g)} · Ж\u00a0${n1(item.fat_g)} · У\u00a0${n1(item.carbs_g)}`;
}

export function gramsField(attrs: string, value: number | string) {
  return `<label class="grams-wrap"><input class="grams-input tnum" ${attrs} value="${value}" inputmode="decimal" min="0.1" step="1" /><span>${ru.gramsUnit}</span></label>`;
}

function mealCard(meal: any, isToday: boolean, deleteConfirmId: number | null) {
  const totals = roundTotals(sumItems(meal.items || []));
  const time = ruTime(meal.eaten_at);
  const confirming = deleteConfirmId === meal.id;
  const mealTypes = ["breakfast", "second_breakfast", "lunch", "dinner", "snack"];
  return `
    <article class="meal-card">
      <div class="spread meal-card-head wrap-gap">
        <div class="row wrap-gap" style="gap:6px">
          <select class="meal-type-select" data-meal-type-edit="${meal.id}" aria-label="Тип приёма">
            ${mealTypes.map((t) => `<option value="${t}" ${meal.meal_type === t ? "selected" : ""}>${mealTypeLabel[t] || t}</option>`).join("")}
          </select>
          <input type="time" class="meal-time-input tnum" data-meal-time-edit="${meal.id}" data-meal-date="${escapeHtml(meal.date)}" value="${escapeHtml(time)}" aria-label="Время приёма" />
        </div>
        <span class="muted tnum" data-meal-kcal="${meal.id}">${kbjuLine(totals)}</span>
      </div>
      ${(meal.items || [])
        .map(
          (item: any) => `
          <div class="meal-item">
            <div class="meal-item-main">
              <textarea class="name-input auto-resize" rows="1" data-name="${item.id}">${escapeHtml(capitalizeDishName(item.name || ""))}</textarea>
              <div class="muted item-meta tnum" data-item-macros="${item.id}">${kbjuLine(item)} ${sourceBadge(item.source)}</div>
              ${item.grams > 0 && item.kcal > 0 ? `<div class="muted tiny tnum">${ru.densityLabel}: ${n0(energyDensity(item.kcal, item.grams))} ккал/100 г · белок ${n1(proteinDensity(item.protein_g, item.kcal))} г/100 ккал${item.fiber_g > 0 ? ` · клетчатка ${n1(item.fiber_g)} г` : ""}</div>` : ""}
              ${item.kcal_warning ? `<div class="warn">${ru.labelKcalWarning}</div>` : ""}
            </div>
            <div class="row item-actions">
              ${gramsField(`data-grams="${item.id}"`, item.grams)}
              <button type="button" class="icon-btn danger-ghost" data-del-item="${item.id}" aria-label="Убрать ингредиент" title="Убрать ингредиент">${icons.close(16)}</button>
            </div>
          </div>`,
        )
        .join("")}
      <div class="meal-card-foot">
        <button type="button" class="chip" data-repeat-meal="${meal.id}">${icons.repeat(14)}<span>${isToday ? "Повторить ещё" : ru.repeatToday}</span></button>
        <button type="button" class="chip" data-fav-meal="${meal.id}">${icons.star(14)}<span>${ru.addFavorite}</span></button>
        <button type="button" class="chip ${confirming ? "danger-chip" : "ghost-chip"}" data-del-meal="${meal.id}">${icons.trash(14)}<span>${confirming ? ru.deleteMealConfirm : ru.deleteMealBtn}</span></button>
      </div>
    </article>`;
}

function checkinForm(checkin: any, summary?: any) {
  const c = checkin || { energy: 3, mood: 3, sleep_hours: null, soreness: 1 };
  const hasManualSleep = checkin?.sleep_hours != null;
  const fromDailyMetrics = summary?.sleep_minutes != null && Number(summary.sleep_minutes) > 0;
  const trackerSleepHours = fromDailyMetrics
    ? Math.round((Number(summary.sleep_minutes) / 60) * 10) / 10
    : !hasManualSleep && summary?.sleep_hours != null && Number(summary.sleep_hours) > 0
      ? Number(summary.sleep_hours)
      : null;
  const sleepInputValue = hasManualSleep
    ? checkin.sleep_hours
    : (trackerSleepHours ?? (checkin ? "" : 7));
  return `
    <form id="checkin-form" class="stack">
      <div class="score-block">
        <span class="field-caption">${ru.energy}</span>
        <div class="scores">${scoreBtns("energy", c.energy)}</div>
      </div>
      <div class="score-block">
        <span class="field-caption">${ru.mood}</span>
        <div class="scores">${scoreBtns("mood", c.mood)}</div>
      </div>
      <div class="score-block">
        <div class="spread">
          <span class="field-caption">${ru.soreness}</span>
          <span class="muted tiny">${ru.sorenessHint}</span>
        </div>
        <div class="scores">${scoreBtns("soreness", c.soreness ?? 1)}</div>
      </div>
      <label class="field-label">
        <div class="spread wrap-gap">
          <span>${ru.sleep}</span>
          ${fromDailyMetrics && trackerSleepHours != null ? `<span class="muted tiny tnum">из трекера: ${trackerSleepHours.toFixed(1)} ч</span>` : ""}
        </div>
        <input class="field tnum" name="sleep_hours" value="${sleepInputValue ?? ""}" inputmode="decimal" placeholder="7.5" />
      </label>
      <input type="hidden" name="energy" value="${c.energy}" />
      <input type="hidden" name="mood" value="${c.mood}" />
      <input type="hidden" name="soreness" value="${c.soreness ?? 1}" />
      <button class="btn block" type="submit">${checkin ? ru.update : "Отметить"}</button>
    </form>`;
}

function scoreBtns(name: string, value: number) {
  return [1, 2, 3, 4, 5]
    .map(
      (n) =>
        `<button type="button" class="score ${Number(value) === n ? "on" : ""}" data-score="${name}" data-value="${n}">${n}</button>`,
    )
    .join("");
}
