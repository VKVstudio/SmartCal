import { escapeHtml, n0, ruDate } from "../format";
import { icons } from "../icons";
import { ru } from "../i18n/ru";
import { effectiveStepGoal, formatRuNumber, formatRuRange, walkStepsRange } from "../../shared/exercises";
import { getUiVisual, type UiVisualKey } from "../../shared/visuals";

const KIND_LABELS: Record<string, string> = {
  walk: "Ходьба",
  strength: "Сила",
  mobility: "Подвижность",
  recovery: "Восстановление",
  cardio: "Бодрый темп",
};

const VENUE_PILLS: Array<{ id: "gym" | "home" | "outdoor" | "mixed"; label: string }> = [
  { id: "gym", label: "Зал" },
  { id: "home", label: "Дома" },
  { id: "outdoor", label: "Улица / шаги" },
  { id: "mixed", label: "Смешанный" },
];

const PACE_PILLS: Array<{ id: "gentle" | "moderate" | "steady"; label: string }> = [
  { id: "gentle", label: "Лайт" },
  { id: "moderate", label: "Рабочий" },
  { id: "steady", label: "На максимум" },
];

const FOCUS_PILLS: Array<{
  id: "full_body" | "glutes_legs" | "chest_arms" | "back_posture" | "core_fatloss" | "martial_arts";
  label: string;
}> = [
  { id: "full_body", label: "Всё тело" },
  { id: "glutes_legs", label: "Ягодицы и ноги" },
  { id: "chest_arms", label: "Грудь и руки" },
  { id: "back_posture", label: "Спина и осанка" },
  { id: "core_fatloss", label: "Живот / сушка" },
  { id: "martial_arts", label: "Единоборства" },
];

export function workoutsView(state: {
  plan: any;
  planToday?: string | null;
  me: any;
  summary: any;
  weather?: any;
  dayOverride?: any;
  healthProfile?: any;
  preferredPace?: string | null;
  uiVisualSeed?: number;
}) {
  const s = state.me?.settings;
  if (s && !s.module_workouts) {
    return `
      <div class="bento">
        <section class="card span-12 stack">
          <h2>${ru.workouts}</h2>
          <p class="muted">Модуль тренировок выключен в профиле, планы пока не создаются.</p>
          <button class="btn secondary" data-tab="profile">Открыть профиль</button>
        </section>
      </div>`;
  }

  const plan = state.plan;
  const today = state.planToday || state.me?.today || state.summary?.today || new Date().toISOString().slice(0, 10);
  const effSteps = effectiveStepGoal(s?.steps_goal_min ?? 7000, s?.steps_goal_max ?? 10000, s?.health_state);
  const stepsRange = effSteps.label;
  const rulesSeen = Boolean(s?.week_rules_seen);
  const weather = state.weather?.available ? state.weather : null;
  const dayOverride = state.dayOverride;
  const venueLabelMap: Record<string, string> = { outdoor: "Улица", home: "Дом", gym: "Зал", mixed: "Смешанно" };
  const venueLabel = venueLabelMap[s?.training_venue || "mixed"] || "Смешанно";
  const venueKey = ["home", "gym", "outdoor"].includes(s?.training_venue) ? s.training_venue : "outdoor";
  const bannerKey = (dayOverride ? "workout-home" : `workout-${venueKey}`) as UiVisualKey;
  const venueImg = getUiVisual(bannerKey, state.me?.user?.sex, state.uiVisualSeed);
  const isFlare = effSteps.isFlare;
  const activePace = state.preferredPace || state.healthProfile?.preferred_pace || state.me?.health_profile?.preferred_pace || "moderate";
  const activeFocus = state.healthProfile?.training_focus || state.me?.health_profile?.training_focus || "full_body";
  const isAiModel = Boolean(plan?.model && !String(plan.model).startsWith("demo"));
  const planSummaryNorm = String(plan?.summary || "").replace(/\u00A0/g, " ");
  const rangeNorm = formatRuRange(s?.steps_goal_min ?? 7000, s?.steps_goal_max ?? 10000).replace(/\u00A0/g, " ");
  const planStale =
    Boolean(plan) &&
    ((isFlare && !/щадящ/i.test(String(plan.title || ""))) ||
      (planSummaryNorm.includes("шагов") && !planSummaryNorm.includes(rangeNorm) && !isFlare));

  return `
    <div class="bento anim-in">
      <section class="span-12 venue-switcher-card" role="group" aria-label="Площадка и режим тренировок">
        <div class="venue-pills">
          ${VENUE_PILLS.map((v) => {
            const active = (s?.training_venue || "mixed") === v.id;
            return `<button type="button" class="venue-pill ${active ? "on" : ""}" aria-pressed="${active}" data-venue-switch="${v.id}">${v.label}</button>`;
          }).join("")}
        </div>
        <div class="pace-pills" role="group" aria-label="Интенсивность тренировок">
          ${PACE_PILLS.map((p) => {
            const active = activePace === p.id;
            return `<button type="button" class="pace-pill ${active ? "on" : ""}" aria-pressed="${active}" data-pace-switch="${p.id}">${p.label}</button>`;
          }).join("")}
        </div>
        <div class="focus-pills" role="group" aria-label="Фокус цели">
          ${FOCUS_PILLS.map((f) => {
            const active = activeFocus === f.id;
            return `<button type="button" class="focus-pill ${active ? "on" : ""}" aria-pressed="${active}" data-focus-switch="${f.id}">${f.label}</button>`;
          }).join("")}
        </div>
      </section>
      <section class="card span-12 stack hero-soft hero-media-card">
        <div class="workouts-hero-top">
          <div class="bento-media-banner">
            <img src="${venueImg}" alt="" width="768" height="576" loading="eager" />
          </div>
          <div class="workouts-hero-body stack">
            <div class="spread wrap-gap">
              <h2>${plan ? escapeHtml(plan.title) : ru.workouts}</h2>
              ${plan ? `<span class="coach-badge ${isAiModel ? "is-ai" : ""}">${isAiModel ? "ИИ-тренер · Qwen4" : "Базовый шаблон"}</span>` : ""}
            </div>
            <p class="muted">${plan ? escapeHtml(plan.summary) : `Плана на эту неделю ещё нет. Дневная цель шагов: ${stepsRange}.`}</p>
            ${planStale ? `<p class="tiny goal-pace-warn">Цели обновились: нажми «${ru.rebuildPlan}», чтобы пересобрать неделю под новые шаги и режим.</p>` : ""}
            <div class="row wrap-gap tiny muted" style="column-gap:12px">
              <span>Площадка: <strong>${venueLabel}</strong></span>
              ${
                isFlare
                  ? `<span>Щадящая цель сегодня: <strong>${stepsRange}</strong> шагов</span>`
                  : `<span>Дневная цель: <strong>${stepsRange}</strong> шагов (вместе с бытовыми)</span>`
              }
            </div>
            <button class="btn wrap-btn" id="make-plan">${icons.refresh(16)}<span>${plan ? ru.rebuildPlan : ru.generatePlan}</span></button>
          </div>
        </div>
        ${
          plan?.today_adaptation
            ? `<div class="adaptation-pill">${icons.sparkle(16)}<span>${escapeHtml(plan.today_adaptation)}</span></div>`
            : ""
        }
        ${
          weather || dayOverride
            ? `<div class="weather-bar spread wrap-gap">
                 <div class="tiny">
                   ${
                     dayOverride
                       ? `<strong>Сегодня дома:</strong> ${escapeHtml(dayOverride.reason || "переключено на домашний блок")}`
                       : `<strong>${escapeHtml(weather.weather.city ? `${weather.weather.city}: ` : "")}${escapeHtml(weather.summary.label)}.</strong> ${escapeHtml(weather.summary.tip)}`
                   }
                 </div>
                 ${
                   dayOverride
                     ? `<button type="button" class="btn sm ghost wrap-btn" data-weather-override="clear">Вернуть план</button>`
                     : `<button type="button" class="btn sm secondary wrap-btn" data-weather-override="indoor_ice">Не иду на улицу / гололёд</button>`
                 }
               </div>`
            : `<div class="weather-bar spread wrap-gap">
                 <span class="tiny muted">Если сегодня плохая погода или гололёд, можно переключить день на домашний блок.</span>
                 <button type="button" class="btn sm secondary wrap-btn" data-weather-override="indoor_ice">Не иду на улицу / гололёд</button>
               </div>`
        }
        <details class="rules-accordion" id="week-rules-accordion" ${rulesSeen ? "" : "open"}>
          <summary>Правила недели</summary>
          <ul class="tiny muted" style="margin:6px 0 0;padding-left:18px;display:grid;gap:4px">
            <li>Прогулки можно проходить за один вечерний выход (с короткими паузами) или делить на 2–3 блока по 20–30 мин (75–90 шагов/мин): вместе с бытовыми шагами они складываются в дневную цель (${stepsRange}).</li>
            <li>При усталости, недосыпе или обострении снижай темп и делай короткие паузы.</li>
            <li>Нажми на любое упражнение, чтобы открыть технику, дыхание, ошибки и более простой вариант.</li>
          </ul>
        </details>
      </section>
      ${
        plan
          ? plan.days
              .map((day: any, dayIndex: number) => {
                const isToday = day.date === today;
                const logs = (plan.logs || []).filter((l: any) => l.date === day.date);
                const logByKey = new Map<string, any>(logs.map((l: any) => [l.session_key, l]));
                const checks = (plan.checks || []).filter((c: any) => c.day_index === dayIndex && c.done);
                const checkSet = new Set<string>(checks.map((c: any) => c.item_id));
                const sessions = (day.sessions || []).map((session: any, sIdx: number) => {
                  const itemId = session.id || `d${dayIndex}-${session.key || `s${sIdx}`}`;
                  const log = logByKey.get(session.key);
                  const done = checkSet.has(itemId) || Boolean(log?.completed);
                  return { session, itemId, log, done };
                });
                const totalMin = sessions.reduce(
                  (acc: number, x: any) => acc + Number(x.session.duration_min || x.log?.duration_min || 0),
                  0,
                );
                const walkMin = sessions
                  .filter((x: any) => x.session.kind === "walk")
                  .reduce((acc: number, x: any) => acc + Number(x.session.duration_min || x.log?.duration_min || 0), 0);
                const everydayEst = s?.activity_level === "sedentary" ? 1200 : 1800;
                const walkEst = walkMin > 0 ? walkStepsRange(walkMin) : null;
                return `
                  <section class="card span-6 day-plan-card ${isToday ? "is-today" : ""}" ${isToday ? `id="today-workout-card"` : ""}>
                    <div class="spread">
                      <div class="row">
                        <span class="weekday-pill ${isToday ? "on" : ""}">${escapeHtml(day.weekday)}</span>
                        <h3>${escapeHtml(day.focus)}</h3>
                      </div>
                      <span class="muted">${isToday ? "Сегодня · " : ""}${ruDate(day.date)}</span>
                    </div>
                    ${day.coach_note ? `<p class="day-coach-note tiny muted">${escapeHtml(day.coach_note)}</p>` : ""}
                    <div class="day-totals tiny muted tnum">Всего ${n0(totalMin)} мин${walkEst ? ` · прогулка ~${escapeHtml(walkEst.label)} + ~${formatRuNumber(everydayEst)} бытовых ≈ ${escapeHtml(formatRuRange(walkEst.min + everydayEst, walkEst.max + everydayEst))} шагов` : ""}</div>
                    <div class="session-list">
                      ${sessions
                        .map(
                          ({ session, itemId, log, done }: any) => `
                          <div class="session ${done ? "done" : ""}">
                            <div class="session-body">
                              <div class="session-title-row">
                                <button type="button" class="exercise-link" data-open-exercise="${escapeHtml(session.exercise_id || "")}" data-exercise-title="${escapeHtml(session.title || log?.title)}" data-week-start="${escapeHtml(plan.week_start)}" data-day-index="${dayIndex}" data-item-id="${escapeHtml(itemId)}">
                                  <strong>${done ? "✓ " : ""}${escapeHtml(session.title || log?.title)}</strong>
                                </button>
                                <span class="kind-chip kind-chip-fixed">${escapeHtml(KIND_LABELS[session.kind] || "Движение")}</span>
                              </div>
                              <div class="muted tiny">
                                ${n0(session.duration_min || log?.duration_min || 25)} мин${session.steps_hint ? ` · прогулка ~${escapeHtml(session.steps_hint)}` : ""}
                                ${session.breathing_plan ? ` · ${session.breathing_plan.inhale_sec}-${session.breathing_plan.hold_sec}-${session.breathing_plan.exhale_sec} × ${session.breathing_plan.cycles} (${Math.round(session.breathing_plan.total_sec / 60)} мин)` : ""}
                                ${session.notes ? ` · ${escapeHtml(session.notes)}` : ""}
                              </div>
                            </div>
                            <button class="btn sm ${done ? "secondary" : ""}" data-workout-check="${escapeHtml(itemId)}" data-week-start="${escapeHtml(plan.week_start)}" data-day-index="${dayIndex}" data-day-date="${escapeHtml(day.date)}" data-workout-id="${log?.id ?? ""}" data-done="${done ? "0" : "1"}">${done ? "✓ Сделано" : "Отметить"}</button>
                          </div>`,
                        )
                        .join("")}
                    </div>
                  </section>`;
              })
              .join("")
          : `<section class="card span-12 stack empty-card">
               <img src="${getUiVisual("empty-workouts", state.me?.user?.sex, state.uiVisualSeed)}" alt="" width="768" height="576" loading="lazy" class="empty-visual" />
               <p class="muted">Нажми «${ru.generatePlan}»: подберём безопасные упражнения, ходьбу и восстановление по профилю и площадке.</p>
             </section>`
      }
    </div>
  `;
}
