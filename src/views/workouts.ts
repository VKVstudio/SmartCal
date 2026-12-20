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
              .map((day: any) => {
                const isToday = day.date === today;
                const logs = (plan.logs || []).filter((l: any) => l.date === day.date);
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
                      ${logs
                        .map(
                          (log: any) => `
                          <div class="session ${log.completed ? "done" : ""}">
                            <div class="session-body">
                              <div class="row wrap-gap">
                                <strong>${log.completed ? "✓ " : ""}${escapeHtml(log.title)}</strong>
                                <span class="kind-chip">${escapeHtml(KIND_LABELS[log.kind] || "Движение")}</span>
                              </div>
                              <div class="muted">${log.duration_min || 25} мин · ${escapeHtml(log.notes || "")}</div>
                            </div>
                            <button class="btn sm ${log.completed ? "secondary" : ""}" data-workout="${log.id}" data-done="${log.completed ? "0" : "1"}">${log.completed ? "Вернуть" : "Сделано"}</button>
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
