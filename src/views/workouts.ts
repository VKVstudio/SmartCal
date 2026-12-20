import { escapeHtml, n0, ruDate } from "../format";
import { icons } from "../icons";
import { ru } from "../i18n/ru";
import { formatRuRange } from "../../shared/exercises";

const KIND_LABELS: Record<string, string> = {
  walk: "Ходьба",
  strength: "Сила",
  mobility: "Подвижность",
  recovery: "Восстановление",
  cardio: "Бодрый темп",
};

export function workoutsView(state: {
  plan: any;
  me: any;
  summary: any;
  weather?: any;
  dayOverride?: any;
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
  const today = state.summary?.today || new Date().toISOString().slice(0, 10);
  const stepsRange = formatRuRange(s?.steps_goal_min ?? 8000, s?.steps_goal_max ?? 12000);
  const rulesSeen = Boolean(s?.week_rules_seen);
  const weather = state.weather?.available ? state.weather : null;
  const dayOverride = state.dayOverride;
  const venueLabelMap: Record<string, string> = { outdoor: "Улица", home: "Дом", gym: "Зал", mixed: "Смешанно" };
  const venueLabel = venueLabelMap[s?.training_venue || "mixed"] || "Смешанно";
  const venueKey = ["home", "gym", "outdoor"].includes(s?.training_venue) ? s.training_venue : "outdoor";
  const venueImg = dayOverride ? "/visuals/workout-home.webp" : `/visuals/workout-${venueKey}.webp`;

  return `
    <div class="bento anim-in">
      <section class="card span-12 stack hero-soft">
        <div class="spread wrap-gap">
          <div class="row wrap-gap" style="align-items:center;flex:1;min-width:220px">
            <img src="${venueImg}" alt="" width="88" height="66" loading="lazy" class="venue-thumb" />
            <div class="plan-head-copy" style="flex:1;min-width:160px">
              <h2>${plan ? escapeHtml(plan.title) : ru.workouts}</h2>
              <p class="muted">${plan ? escapeHtml(plan.summary) : `Плана на эту неделю ещё нет. Дневная цель шагов: ${stepsRange}.`}</p>
              <div class="row wrap-gap tiny muted" style="margin-top:4px;column-gap:12px">
                <span>Площадка: <strong>${venueLabel}</strong></span>
                <span>Дневная цель: <strong>${stepsRange}</strong> шагов</span>
              </div>
            </div>
          </div>
          <button class="btn wrap-btn" id="make-plan">${icons.refresh(16)}<span>${plan ? ru.rebuildPlan : ru.generatePlan}</span></button>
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
                     ? `<button type="button" class="btn sm ghost" data-weather-override="clear">Вернуть план</button>`
                     : `<button type="button" class="btn sm secondary" data-weather-override="indoor_ice">Не иду на улицу / гололёд</button>`
                 }
               </div>`
            : `<div class="weather-bar spread wrap-gap">
                 <span class="tiny muted">Если сегодня плохая погода или гололёд, можно переключить день на домашний блок.</span>
                 <button type="button" class="btn sm secondary" data-weather-override="indoor_ice">Не иду на улицу / гололёд</button>
               </div>`
        }
        <details class="rules-accordion" id="week-rules-accordion" ${rulesSeen ? "" : "open"}>
          <summary>Правила недели</summary>
          <ul class="tiny muted" style="margin:6px 0 0;padding-left:18px;display:grid;gap:4px">
            <li>Шаги прогулки (75-90 шагов/мин) считаются отдельно от общей дневной цели (${stepsRange}).</li>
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
                return `
                  <section class="card span-6 day-plan-card ${isToday ? "is-today" : ""}" ${isToday ? `id="today-workout-card"` : ""}>
                    <div class="spread">
                      <div class="row">
                        <span class="weekday-pill ${isToday ? "on" : ""}">${escapeHtml(day.weekday)}</span>
                        <h3>${escapeHtml(day.focus)}</h3>
                      </div>
                      <span class="muted">${isToday ? "Сегодня · " : ""}${ruDate(day.date)}</span>
                    </div>
                    <div class="session-list">
                      ${sessions
                        .map(
                          ({ session, itemId, log, done }: any) => `
                          <div class="session ${done ? "done" : ""}">
                            <div class="session-body">
                              <div class="session-title-row">
                                <button type="button" class="exercise-link" data-open-exercise="${escapeHtml(session.exercise_id || "")}" data-exercise-title="${escapeHtml(log?.title || session.title)}" data-week-start="${escapeHtml(plan.week_start)}" data-day-index="${dayIndex}" data-item-id="${escapeHtml(itemId)}">
                                  <strong>${done ? "✓ " : ""}${escapeHtml(log?.title || session.title)}</strong>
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
          : `<section class="card span-12 stack empty-card" style="align-items:center;text-align:center">
               <img src="/visuals/empty-workouts.webp" alt="" width="240" height="180" loading="lazy" class="empty-visual" />
               <p class="muted">Нажми «${ru.generatePlan}» - подберём безопасные упражнения, ходьбу и восстановление по профилю и площадке.</p>
             </section>`
      }
    </div>
  `;
}
