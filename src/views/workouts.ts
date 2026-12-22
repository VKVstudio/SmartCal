import { escapeHtml, n0, pct, ruDate } from "../format";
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
  { id: "outdoor", label: "Улица" },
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
  { id: "core_fatloss", label: "Живот и сушка" },
  { id: "martial_arts", label: "Единоборства" },
];

const WEEKDAY_SHORT: Record<string, string> = {
  понедельник: "Пн",
  вторник: "Вт",
  среда: "Ср",
  четверг: "Чт",
  пятница: "Пт",
  суббота: "Сб",
  воскресенье: "Вс",
  пн: "Пн",
  вт: "Вт",
  ср: "Ср",
  чт: "Чт",
  пт: "Пт",
  сб: "Сб",
  вс: "Вс",
};

function shortWeekday(raw: unknown): string {
  const s = String(raw || "").trim();
  const mapped = WEEKDAY_SHORT[s.toLowerCase()];
  if (mapped) return mapped;
  return s ? s.slice(0, 2) : "Дн";
}

function buildDayMeta(day: any, dayIndex: number, plan: any, activityLevel?: string | null) {
  const rawSessions: any[] = Array.isArray(day.sessions) ? day.sessions : [];
  const isRest = Boolean(day.is_rest) || rawSessions.length === 0;
  if (isRest) {
    return {
      isRest: true,
      sessions: [] as any[],
      totalMin: 0,
      everydayEst: activityLevel === "sedentary" ? 1200 : 1800,
      walkEst: null,
      doneCount: 0,
      allDone: false,
      hasActive: false,
    };
  }
  const logs = (plan?.logs || []).filter((l: any) => l.date === day.date);
  const logByKey = new Map<string, any>(logs.map((l: any) => [l.session_key, l]));
  const checks = (plan?.checks || []).filter((c: any) => c.day_index === dayIndex && c.done);
  const checkSet = new Set<string>(checks.map((c: any) => c.item_id));
  const sessions = rawSessions.map((session: any, sIdx: number) => {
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
  const everydayEst = activityLevel === "sedentary" ? 1200 : 1800;
  const walkEst = walkMin > 0 ? walkStepsRange(walkMin) : null;
  const doneCount = sessions.filter((x: any) => x.done).length;
  const allDone = sessions.length > 0 && doneCount === sessions.length;
  const hasActive = sessions.some((x: any) => x.session.kind === "strength" || x.session.kind === "cardio");
  return { isRest: false, sessions, totalMin, everydayEst, walkEst, doneCount, allDone, hasActive };
}

function renderDayFocusCard(
  day: any,
  dayIndex: number,
  meta: ReturnType<typeof buildDayMeta>,
  plan: any,
  today: string,
  isSelected: boolean,
): string {
  const isToday = day.date === today;
  const { isRest, sessions, totalMin, everydayEst, walkEst, doneCount } = meta;
  if (isRest) {
    return `
      <section class="card day-focus-card is-rest ${isToday ? "is-today" : ""} ${isSelected ? "is-selected" : ""}" ${isToday ? `id="today-workout-card"` : ""}>
        <div class="day-focus-head">
          <div class="day-focus-title-group">
            <div class="row wrap-gap" style="gap: 6px">
              <span class="weekday-pill ${isToday || isSelected ? "on" : ""}">${escapeHtml(shortWeekday(day.weekday))}</span>
              <span class="day-date-tag tnum">${isToday ? "Сегодня · " : ""}${ruDate(day.date)}</span>
              <span class="day-duration-pill">Отдых</span>
            </div>
            <h3>${escapeHtml(day.focus || "День полного отдыха")}</h3>
          </div>
          <span class="day-done-counter">Восстановление</span>
        </div>
        <div class="rest-day-card">
          <div class="rest-day-title">${icons.sparkle(16)}<strong>День полного отдыха</strong></div>
          ${day.coach_note ? `<p class="rest-day-note">${escapeHtml(day.coach_note)}</p>` : ""}
          <p class="rest-day-recovery tiny muted">Сон 7,5–8 часов, вода по норме и спокойный добор белка помогут мышцам и нервной системе восстановиться.</p>
        </div>
      </section>`;
  }
  return `
    <section class="card day-focus-card ${isToday ? "is-today" : ""} ${isSelected ? "is-selected" : ""}" ${isToday ? `id="today-workout-card"` : ""}>
      <div class="day-focus-head">
        <div class="day-focus-title-group">
          <div class="row wrap-gap" style="gap: 6px">
            <span class="weekday-pill ${isToday || isSelected ? "on" : ""}">${escapeHtml(shortWeekday(day.weekday))}</span>
            <span class="day-date-tag tnum">${isToday ? "Сегодня · " : ""}${ruDate(day.date)}</span>
            <span class="day-duration-pill tnum">${n0(totalMin)} мин</span>
          </div>
          <h3>${escapeHtml(day.focus)}</h3>
        </div>
        <span class="day-done-counter tnum">${doneCount}/${sessions.length}</span>
      </div>
      ${day.coach_note ? `<p class="day-coach-note tiny muted">${escapeHtml(day.coach_note)}</p>` : ""}
      ${
        walkEst
          ? `<div class="day-totals tiny muted tnum">Прогулка ~${escapeHtml(walkEst.label)} + ~${formatRuNumber(everydayEst)} бытовых ≈ ${escapeHtml(formatRuRange(walkEst.min + everydayEst, walkEst.max + everydayEst))} шагов</div>`
          : ""
      }
      <div class="session-list">
        ${sessions
          .map(({ session, itemId, log, done }: any, sIdx: number) => {
            const title = session.title || log?.title || "Упражнение";
            const dur = n0(session.duration_min || log?.duration_min || 25);
            const breathingInfo = session.breathing_plan
              ? `${session.breathing_plan.inhale_sec}-${session.breathing_plan.hold_sec}-${session.breathing_plan.exhale_sec} × ${session.breathing_plan.cycles} (${Math.round(session.breathing_plan.total_sec / 60)} мин)`
              : "";
            return `
              <div class="session-row ${done ? "done" : ""}">
                <span class="exercise-num tnum ${done ? "is-done" : ""}" aria-hidden="true">${done ? icons.check(13) : sIdx + 1}</span>
                <div class="session-body">
                  <div class="session-title-row">
                    <button
                      type="button"
                      class="exercise-link"
                      data-open-exercise="${escapeHtml(session.exercise_id || "")}"
                      data-exercise-title="${escapeHtml(title)}"
                      data-week-start="${escapeHtml(plan.week_start)}"
                      data-day-index="${dayIndex}"
                      data-item-id="${escapeHtml(itemId)}"
                    >
                      <strong>${escapeHtml(title)}</strong>
                    </button>
                    <span class="kind-chip kind-chip-fixed">${escapeHtml(KIND_LABELS[session.kind] || "Движение")}</span>
                  </div>
                  <div class="session-meta tiny muted tnum">
                    <span>${dur} мин</span>${session.steps_hint ? ` · <span>~${escapeHtml(session.steps_hint)}</span>` : ""}${breathingInfo ? ` · <span>${breathingInfo}</span>` : ""}
                  </div>
                  ${session.notes ? `<p class="session-rationale tiny">${escapeHtml(session.notes)}</p>` : ""}
                </div>
                <button
                  type="button"
                  class="btn sm session-check-btn ${done ? "is-done" : ""}"
                  data-workout-check="${escapeHtml(itemId)}"
                  data-week-start="${escapeHtml(plan.week_start)}"
                  data-day-index="${dayIndex}"
                  data-day-date="${escapeHtml(day.date)}"
                  data-workout-id="${log?.id ?? ""}"
                  data-done="${done ? "0" : "1"}"
                >${done ? `${icons.check(14)}<span>Сделано</span>` : "Отметить"}</button>
              </div>`;
          })
          .join("")}
      </div>
    </section>`;
}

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
  selectedWorkoutDay?: number | null;
  showAllWorkoutDays?: boolean;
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

  const rawVenue = s?.training_venue || "mixed";
  const venueKey = (["gym", "home", "outdoor", "mixed"].includes(rawVenue) ? rawVenue : "mixed") as
    | "gym"
    | "home"
    | "outdoor"
    | "mixed";
  const visualVenueKey = venueKey === "mixed" ? "outdoor" : venueKey;
  const bannerKey = (dayOverride ? "workout-home" : `workout-${visualVenueKey}`) as UiVisualKey;
  const venueImg = getUiVisual(bannerKey, state.me?.user?.sex, state.uiVisualSeed);

  const isFlare = effSteps.isFlare;
  const activePace =
    state.preferredPace || state.healthProfile?.preferred_pace || state.me?.health_profile?.preferred_pace || "moderate";
  const activeFocus =
    state.healthProfile?.training_focus || state.me?.health_profile?.training_focus || "full_body";

  const venueLabel = VENUE_PILLS.find((v) => v.id === venueKey)?.label || "Смешанный";
  const paceLabel = PACE_PILLS.find((p) => p.id === activePace)?.label || "Рабочий";
  const focusLabel = FOCUS_PILLS.find((f) => f.id === activeFocus)?.label || "Всё тело";

  const isAiModel = Boolean(plan?.model && !String(plan.model).startsWith("demo"));
  const coachBadge = plan ? (isAiModel ? "ИИ-тренер · Qwen4" : "Базовый шаблон") : "Умный план";
  const planSummaryNorm = String(plan?.summary || "").replace(/\u00A0/g, " ");
  const rangeNorm = formatRuRange(s?.steps_goal_min ?? 7000, s?.steps_goal_max ?? 10000).replace(/\u00A0/g, " ");
  const planStale =
    Boolean(plan) &&
    ((isFlare && !/щадящ/i.test(String(plan.title || ""))) ||
      (planSummaryNorm.includes("шагов") && !planSummaryNorm.includes(rangeNorm) && !isFlare));

  const days: any[] = Array.isArray(plan?.days) ? plan.days : [];
  const dayMetas = days.map((day, idx) => buildDayMeta(day, idx, plan, s?.activity_level));
  const totalSessionsCount = dayMetas.reduce((acc, m) => acc + (m.isRest ? 0 : m.sessions.length), 0);
  const doneSessionsCount = dayMetas.reduce((acc, m) => acc + (m.isRest ? 0 : m.doneCount), 0);
  const progressPct = pct(doneSessionsCount, totalSessionsCount);

  const todayIdx = days.findIndex((d) => d.date === today);
  const defaultIdx = todayIdx >= 0 ? todayIdx : 0;
  const selectedIdx =
    state.selectedWorkoutDay != null && state.selectedWorkoutDay >= 0 && state.selectedWorkoutDay < days.length
      ? state.selectedWorkoutDay
      : defaultIdx;
  const showAll = Boolean(state.showAllWorkoutDays);

  const weatherTemp = weather?.weather?.temp_c != null ? `${Math.round(weather.weather.temp_c)} °C` : null;
  const weatherCity = weather?.weather?.city || (dayOverride ? "Сегодня дома" : "Погода");
  const weatherNote = dayOverride
    ? dayOverride.reason || "Переключено на домашний блок"
    : weather
      ? weather.summary?.label || "Комфортно для прогулки"
      : "Город не задан";

  return `
    <div class="stack workouts-stage venue-theme-${venueKey} anim-in">
      <section class="venue-switcher-card" role="group" aria-label="Площадка и режим тренировок">
        <div class="venue-pills">
          ${VENUE_PILLS.map((v) => {
            const active = venueKey === v.id;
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

      <div class="workouts-top-layout">
        <section class="card hero-bento-card">
          <div class="hero-bento-media">
            <img src="${venueImg}" alt="" width="768" height="576" loading="eager" />
            <div class="hero-bento-scrim" aria-hidden="true"></div>
            <span class="hero-coach-badge ${isAiModel ? "is-ai" : ""}">${escapeHtml(coachBadge)}</span>
            <div class="hero-bento-overlay">
              <h2>${plan ? escapeHtml(plan.title) : ru.workouts}</h2>
              <p class="hero-bento-meta">${escapeHtml(venueLabel)} · ${escapeHtml(paceLabel)} · ${escapeHtml(focusLabel)}</p>
            </div>
          </div>
          <div class="hero-bento-body stack">
            <p class="coach-rationale">${plan ? escapeHtml(plan.summary) : `Плана на эту неделю ещё нет. Собери безопасный недельный маршрут под площадку «${escapeHtml(venueLabel)}» и цель ${stepsRange} шагов.`}</p>
            ${planStale ? `<p class="tiny goal-pace-warn">Цели обновились: нажми «${ru.rebuildPlan}», чтобы пересобрать неделю под новые шаги и режим.</p>` : ""}
            ${
              plan?.today_adaptation
                ? `<div class="adaptation-pill">${icons.sparkle(16)}<span>${escapeHtml(plan.today_adaptation)}</span></div>`
                : ""
            }
            <div class="hero-action-row">
              <button type="button" class="btn sm wrap-btn" id="make-plan">${icons.refresh(15)}<span>${plan ? ru.rebuildPlan : ru.generatePlan}</span></button>
              ${s?.module_coach !== false ? `<button type="button" class="btn secondary sm wrap-btn" data-open="coach_chat">${icons.chat(15)}<span>Обсудить с коучем</span></button>` : ""}
              ${isFlare ? `<span class="flare-chip">Щадящий режим</span>` : ""}
            </div>
          </div>
        </section>

        <div class="workouts-bento-grid">
          <article class="card bento-tile">
            <div class="bento-tile-head">
              <span class="bento-tile-kicker">${escapeHtml(weatherCity)}</span>
              ${dayOverride ? `<span class="bento-pill-tag">Дома</span>` : ""}
            </div>
            <div class="bento-kpi tnum">${weatherTemp ? escapeHtml(weatherTemp) : dayOverride ? "Дома" : escapeHtml(venueLabel)}</div>
            <p class="bento-tile-note tiny muted">${escapeHtml(weatherNote)}</p>
            <button
              type="button"
              class="btn sm secondary bento-tile-btn"
              data-weather-override="${dayOverride ? "clear" : "indoor_ice"}"
            >${dayOverride ? "Вернуть план" : "Дома / гололёд"}</button>
          </article>

          <article class="card bento-tile">
            <div class="bento-tile-head">
              <span class="bento-tile-kicker">${isFlare ? "Щадящие шаги" : "Цель шагов"}</span>
              <span class="bento-tile-pct tnum">${progressPct}%</span>
            </div>
            <div class="bento-kpi tnum">${escapeHtml(stepsRange)}</div>
            <p class="bento-tile-note tiny muted tnum">${doneSessionsCount} / ${totalSessionsCount} выполнено</p>
            <div class="wo-progress-track" role="progressbar" aria-valuenow="${progressPct}" aria-valuemin="0" aria-valuemax="100">
              <div class="wo-progress-fill" style="width: ${progressPct}%"></div>
            </div>
          </article>
        </div>
      </div>

      ${
        plan && days.length > 0
          ? `
            <section class="workout-days-wrap stack" aria-label="Дни тренировочной недели">
              <div class="workout-day-strip" role="tablist" aria-label="Выбор дня недели">
                ${days
                  .map((day, idx) => {
                    const m = dayMetas[idx];
                    const isSelected = idx === selectedIdx;
                    const isToday = day.date === today;
                    const dayNum = Number(String(day.date || "").split("-")[2]) || idx + 1;
                    return `
                      <button
                        type="button"
                        role="tab"
                        aria-selected="${isSelected}"
                        class="workout-day-chip ${isSelected ? "on" : ""} ${isToday ? "is-today" : ""} ${m.allDone ? "is-done" : ""} ${m.isRest ? "is-rest" : ""}"
                        data-select-workout-day="${idx}"
                      >
                        <small>${escapeHtml(shortWeekday(day.weekday))}</small>
                        <strong class="tnum">${dayNum}</strong>
                        <span class="day-dot ${m.isRest ? "rest" : m.allDone ? "done" : m.hasActive ? "active" : "rest"}" aria-hidden="true">${!m.isRest && m.allDone ? "✓" : ""}</span>
                      </button>`;
                  })
                  .join("")}
              </div>

              ${
                showAll
                  ? `<div class="stack">${days.map((day, idx) => renderDayFocusCard(day, idx, dayMetas[idx], plan, today, idx === selectedIdx)).join("")}</div>`
                  : renderDayFocusCard(days[selectedIdx], selectedIdx, dayMetas[selectedIdx], plan, today, true)
              }

              <button type="button" class="btn secondary sm block toggle-all-days-btn" data-toggle-all-days>
                ${showAll ? "Свернуть к одному дню" : "Показать всю неделю"}
              </button>
            </section>
          `
          : `
            <section class="card stack empty-card">
              <img src="${getUiVisual("empty-workouts", state.me?.user?.sex, state.uiVisualSeed)}" alt="" width="768" height="576" loading="lazy" class="empty-visual" />
              <p class="muted">Нажми «${ru.generatePlan}»: подберём безопасные упражнения, ходьбу и восстановление по профилю и площадке.</p>
            </section>
          `
      }

      <details class="card rules-accordion workouts-rules" id="week-rules-accordion" ${rulesSeen ? "" : "open"}>
        <summary>Правила недели</summary>
        <ul class="tiny muted" style="margin:8px 0 0;padding-left:18px;display:grid;gap:4px">
          <li>Прогулки можно проходить за один вечерний выход (с короткими паузами) или делить на 2–3 блока по 20–30 мин (75–90 шагов/мин): вместе с бытовыми шагами они складываются в дневную цель (${stepsRange}).</li>
          <li>При усталости, недосыпе или обострении снижай темп и делай короткие паузы.</li>
          <li>Нажми на любое упражнение, чтобы открыть технику, дыхание, ошибки и более простой вариант.</li>
        </ul>
      </details>
    </div>
  `;
}
