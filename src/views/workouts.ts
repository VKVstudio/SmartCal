import { escapeHtml, n0, ruDate } from "../format";
import { icons } from "../icons";
import { ru } from "../i18n/ru";

const KIND_LABELS: Record<string, string> = {
  walk: "Ходьба",
  strength: "Сила",
  mobility: "Подвижность",
  recovery: "Восстановление",
  cardio: "Бодрый темп",
};

export function workoutsView(state: { plan: any; me: any; summary: any }) {
  const s = state.me?.settings;
  if (s && !s.module_workouts) {
    return `
      <div class="bento">
        <section class="card span-12 stack">
          <h2>${ru.workouts}</h2>
          <p class="muted">Модуль тренировок выключен в профиле — генерация планов не расходует запросы.</p>
          <button class="btn secondary" data-tab="profile">Открыть профиль</button>
        </section>
      </div>`;
  }

  const plan = state.plan;
  const today = state.summary?.today || new Date().toISOString().slice(0, 10);
  const stepsRange = `${n0(s?.steps_goal_min ?? 8000)}–${n0(s?.steps_goal_max ?? 12000)}`;

  return `
    <div class="bento anim-in">
      <section class="card span-12 stack hero-soft">
        <div class="spread wrap-gap">
          <div class="plan-head-copy">
            <h2>${plan ? escapeHtml(plan.title) : ru.workouts}</h2>
            <p class="muted">${plan ? escapeHtml(plan.summary) : `Плана на эту неделю ещё нет. Ориентир шагов из профиля: ${stepsRange}.`}</p>
          </div>
          <button class="btn wrap-btn" id="make-plan">${icons.refresh(16)}<span>${plan ? ru.rebuildPlan : ru.generatePlan}</span></button>
        </div>
        ${
          plan?.today_adaptation
            ? `<div class="adaptation-pill">${icons.sparkle(16)}<span>${escapeHtml(plan.today_adaptation)}</span></div>`
            : ""
        }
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
                              <div class="row wrap-gap">
                                <strong>${done ? "✓ " : ""}${escapeHtml(log?.title || session.title)}</strong>
                                <span class="kind-chip">${escapeHtml(KIND_LABELS[session.kind] || "Движение")}</span>
                              </div>
                              <div class="muted">${session.duration_min || log?.duration_min || 25} мин · ${escapeHtml(session.notes || log?.notes || "")}</div>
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
               <p class="muted">Нажми «${ru.generatePlan}» — подберём ходьбу, мягкую силу или восстановление по последним дням и инвентарю из профиля.</p>
             </section>`
      }
    </div>
  `;
}
