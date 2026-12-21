import {
  DAY_FOCUS_POOL,
  findExerciseById,
  findExerciseByTitle,
  formatRuNumber,
  formatRuRange,
  isExerciseSafe,
  pickSafeReplacement,
  splitWalkBlocks,
  walkStepsRange,
  type ExerciseItem,
} from "./exercises";
import { addDaysIso } from "./nutrition";
import { analyzeMedicalProfile, formatMedicalGuidanceForPrompt, type MedicalGuidance } from "./medical-rules";
import { extractJsonObject } from "./recognition";
import { sanitizeRussianText } from "./sanitize";
import type {
  Equipment,
  GoalMode,
  HealthCheckin,
  HealthProfile,
  HealthState,
  TrainingVenue,
  WorkoutDayPlan,
  WorkoutKind,
  WorkoutPlanPayload,
  WorkoutSession,
} from "./types";

const WEEKDAYS = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];

export interface CoachContext {
  displayName: string;
  weekStart: string;
  kcalTarget: number;
  proteinTarget: number;
  avgKcal: number;
  avgProtein: number;
  weightTrendKg: number | null;
  avgSteps: number | null;
  stepsGoalMin: number;
  stepsGoalMax: number;
  holidayMode: boolean;
  profile: HealthProfile;
  checkin: HealthCheckin | null;
  recentFoods: string[];
  loggedDays: number;
  cyclePhaseLabel?: string;
  medicalFlags?: string;
  medicalGuidance?: MedicalGuidance;
  healthState?: HealthState;
  goalMode?: GoalMode;
  venue?: TrainingVenue;
  weatherSummary?: string;
}

export function normalizeEquipment(eq: Equipment): "walking_only" | "home_bodyweight" | "home_gear" | "gym" {
  if (eq === "walking_only") return "walking_only";
  if (eq === "home_gear") return "home_gear";
  if (eq === "gym") return "gym";
  return "home_bodyweight";
}

export function equipmentRuLabel(eq: Equipment): string {
  switch (normalizeEquipment(eq)) {
    case "walking_only":
      return "только ходьба";
    case "home_bodyweight":
      return "ходьба и свой вес дома";
    case "home_gear":
      return "домашний инвентарь";
    case "gym":
      return "тренажёрный зал";
  }
}

export function weekdayLabel(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

export function mondayOf(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  return addDaysIso(date, diff);
}

function sessionFromExercise(
  ex: ExerciseItem,
  key: string,
  dayIndex: number,
  extraNote = "",
  durationOverrideMin?: number,
  titleOverride?: string,
): WorkoutSession {
  const duration = Math.max(5, Math.round(durationOverrideMin ?? ex.defaultDurationMin));
  const stepsInfo = ex.kind === "walk" ? walkStepsRange(duration) : null;
  const breathNote = ex.breathingPlan
    ? ` Циклы: ${ex.breathingPlan.cycles} (${Math.round(ex.breathingPlan.total_sec / 60)} мин).`
    : "";
  const baseParams = ex.kind === "walk" ? "" : `${ex.params.sets}, ${ex.params.reps}.`;
  return {
    id: `d${dayIndex}-${key}`,
    key,
    exercise_id: ex.id,
    title: sanitizeRussianText(titleOverride || ex.title),
    kind: ex.kind,
    duration_min: duration,
    notes: sanitizeRussianText(`${baseParams}${breathNote}${extraNote ? ` ${extraNote}` : ""}`.trim()).slice(0, 240),
    steps_hint: stepsInfo ? stepsInfo.label : null,
    venue: ex.venues[0] ?? null,
    breathing_plan: ex.breathingPlan ?? null,
  };
}

function buildDayWalkSessions(
  walkEx: ExerciseItem,
  dayIndex: number,
  blocks: number[],
  note: string,
): WorkoutSession[] {
  const baseNote = note.trim() || "Спокойный темп, ровное дыхание.";
  if (blocks.length <= 1) {
    return [sessionFromExercise(walkEx, `walk-${dayIndex}`, dayIndex, baseNote, blocks[0])];
  }
  const flexCue = "Можно пройти за 1 вечерний выход или разбить на части с паузой.";
  const splitNote = baseNote.includes(flexCue) ? baseNote : `${baseNote} ${flexCue}`.trim();
  return blocks.map((minutes, idx) =>
    sessionFromExercise(
      walkEx,
      `walk-${dayIndex}-${idx + 1}`,
      dayIndex,
      splitNote,
      minutes,
      `Прогулка, блок ${idx + 1} из ${blocks.length}`,
    ),
  );
}

function effectiveVenue(ctx: CoachContext): TrainingVenue {
  if (ctx.venue) return ctx.venue;
  const eq = normalizeEquipment(ctx.profile.equipment);
  if (eq === "gym") return "gym";
  if (eq === "walking_only") return "outdoor";
  if (eq === "home_bodyweight" || eq === "home_gear") return "home";
  return "mixed";
}

export function needsRecovery(ctx: Pick<CoachContext, "checkin" | "loggedDays" | "avgKcal" | "kcalTarget">): boolean {
  const c = ctx.checkin;
  if (c) {
    if (c.energy <= 2) return true;
    if (c.sleep_hours != null && c.sleep_hours < 6) return true;
    if (c.sleep_quality != null && c.sleep_quality <= 2) return true;
    if (c.soreness != null && c.soreness >= 4) return true;
  }
  return false;
}

export function steepDeficit(ctx: Pick<CoachContext, "loggedDays" | "avgKcal" | "kcalTarget">): boolean {
  // Require at least 3 realistic logged days before flagging steep deficit
  if (ctx.loggedDays < 3 || ctx.avgKcal <= 0 || ctx.kcalTarget <= 0) return false;
  return ctx.avgKcal < ctx.kcalTarget * 0.72;
}

/**
 * Dynamic daily adaptation banner computed ONLY from today's check-in.
 * Never baked permanently into weekday cards.
 */
export function buildTodayAdaptation(checkin: HealthCheckin | null, stepsGoalMin: number): string | null {
  if (!checkin) return null;
  const reasons: string[] = [];
  if (checkin.sleep_hours != null && checkin.sleep_hours < 6) {
    reasons.push(`сон ${checkin.sleep_hours} ч`);
  }
  if (checkin.sleep_quality != null && checkin.sleep_quality <= 2) {
    reasons.push(`качество сна ${checkin.sleep_quality}/5`);
  }
  if (checkin.energy <= 2) {
    reasons.push(`энергия ${checkin.energy}/5`);
  }
  if (checkin.soreness != null && checkin.soreness >= 4) {
    reasons.push(`усталость мышц ${checkin.soreness}/5`);
  }
  if (reasons.length) {
    const gentleSteps = Math.min(5500, Math.max(3000, Math.round((stepsGoalMin * 0.6) / 500) * 500));
    return `Адаптация на сегодня (${reasons.join(", ")}): лучше снизить темп на 25-30%, сделать спокойную прогулку от ${formatRuNumber(gentleSteps)} шагов и лёгкую растяжку.`;
  }
  if (checkin.energy >= 4 && (checkin.sleep_hours == null || checkin.sleep_hours >= 7)) {
    return "Адаптация на сегодня: силы и сон хорошие, можно идти по основному плану.";
  }
  return null;
}

export function demoWorkoutPlan(ctx: CoachContext): WorkoutPlanPayload {
  const eq = normalizeEquipment(ctx.profile.equipment);
  const walkingOnly = eq === "walking_only";
  const venue = effectiveVenue(ctx);
  const med =
    ctx.medicalGuidance ??
    analyzeMedicalProfile(ctx.profile.medical_conditions, ctx.profile.medical_notes, ctx.medicalFlags || "", ctx.healthState || "calm");
  const constraintsText = `${ctx.profile.injuries} ${ctx.profile.constraints_notes} ${ctx.medicalFlags || ""}`;
  const gentleMedical =
    med.flags.noOverheating ||
    med.flags.noValsalva ||
    /гипертон|давлен|сердц|аритм|анем|ферритин|астм|диабет|варикоз|головокруж/i.test(constraintsText);
  const pauseNote = med.flags.postMealPause ? "Пауза после еды от 90 мин." : "";
  const coolNote = med.flags.noOverheating ? "Прохладный темп, вода и паузы отдыха." : "";
  const breathSafetyNote =
    med.flags.noValsalva || gentleMedical ? "Ровный выдох, без задержки дыхания и натуживания." : "";
  const stepsLabel = `${formatRuRange(ctx.stepsGoalMin, ctx.stepsGoalMax)} шагов`;
  const recoveryMode = steepDeficit(ctx) || ctx.healthState === "flare";

  const usedIds = new Set<string>();
  const pick = (kind: WorkoutKind, preferredVenue: TrainingVenue = venue): ExerciseItem => {
    const chosen = pickSafeReplacement(usedIds, med.flags, preferredVenue, kind);
    usedIds.add(chosen.id);
    return chosen;
  };

  const days: WorkoutDayPlan[] = [];
  for (let i = 0; i < 7; i++) {
    const date = addDaysIso(ctx.weekStart, i);
    const weekday = weekdayLabel(date);
    const focus = DAY_FOCUS_POOL[i % DAY_FOCUS_POOL.length];

    if (walkingOnly) {
      const walkEx = i === 6 ? pick("recovery", venue) : pick("walk", venue);
      if (walkEx.kind === "walk") {
        const blocks = splitWalkBlocks(ctx.stepsGoalMin, { gentle: gentleMedical, flare: recoveryMode, hasOtherWorkout: false });
        const sessions = buildDayWalkSessions(walkEx, i, blocks, `${coolNote} ${pauseNote}`.trim());
        days.push({ date, weekday, focus, sessions });
      } else {
        days.push({ date, weekday, focus, sessions: [sessionFromExercise(walkEx, "recover-walk", i, `${coolNote} ${pauseNote}`.trim())] });
      }
      continue;
    }

    if (recoveryMode && (i === 0 || i === 3 || i === 6)) {
      const recEx = pick("recovery", "home");
      const walkEx = pick("walk", venue);
      const blocks = splitWalkBlocks(ctx.stepsGoalMin, { gentle: true, flare: true, hasOtherWorkout: true });
      days.push({
        date,
        weekday,
        focus: i === 6 ? "Спокойное восстановление" : "Бережный день",
        sessions: [
          sessionFromExercise(recEx, `rec-${i}`, i, `${pauseNote} ${coolNote}`.trim()),
          ...buildDayWalkSessions(walkEx, i, blocks, `${coolNote} ${pauseNote}`.trim()),
        ],
      });
      continue;
    }

    if (i === 1 || i === 4) {
      const walkEx = pick("walk", venue);
      const strengthEx = pick("strength", venue);
      const blocks = splitWalkBlocks(ctx.stepsGoalMin, { gentle: gentleMedical, flare: recoveryMode, hasOtherWorkout: true });
      const walkSessions = buildDayWalkSessions(walkEx, i, blocks, `${pauseNote} ${coolNote}`.trim());
      const strengthSession = sessionFromExercise(
        strengthEx,
        `strength-${i}`,
        i,
        `${breathSafetyNote} ${coolNote}`.trim(),
      );
      days.push({
        date,
        weekday,
        focus: med.flags.protectJoints || med.flags.noValsalva ? "Мягкая стабилизация" : i === 1 ? "Спокойная сила" : "Опора и спина",
        sessions: [...walkSessions, strengthSession],
      });
      continue;
    }

    if (i === 3) {
      const mobEx = pick("mobility", venue);
      const walkEx = pick("walk", venue);
      const blocks = splitWalkBlocks(ctx.stepsGoalMin, { gentle: gentleMedical, flare: recoveryMode, hasOtherWorkout: true });
      days.push({
        date,
        weekday,
        focus: "Подвижность и баланс",
        sessions: [
          sessionFromExercise(mobEx, `mob-${i}`, i, pauseNote),
          ...buildDayWalkSessions(walkEx, i, blocks, `${coolNote}`.trim()),
        ],
      });
      continue;
    }

    const walkEx = i === 6 ? pick("recovery", venue) : pick("walk", venue);
    if (walkEx.kind === "walk") {
      const blocks = splitWalkBlocks(ctx.stepsGoalMin, { gentle: gentleMedical, flare: recoveryMode, hasOtherWorkout: false });
      days.push({
        date,
        weekday,
        focus,
        sessions: buildDayWalkSessions(walkEx, i, blocks, `${coolNote}`.trim()),
      });
    } else {
      days.push({
        date,
        weekday,
        focus,
        sessions: [sessionFromExercise(walkEx, `rec-${i}`, i, `${coolNote}`.trim())],
      });
    }
  }

  const title = walkingOnly
    ? "Неделя ходьбы и шагов"
    : recoveryMode
      ? "Щадящая неделя движения"
      : "Сбалансированная неделя движения";

  const summary = walkingOnly
    ? `План только на ходьбу блоками по 15-30 мин, без силовых и зала. Ориентир дня с бытовыми шагами: ${stepsLabel}.`
    : `Формат: ${equipmentRuLabel(ctx.profile.equipment)}. Дневная цель с бытовыми шагами: ${stepsLabel}. Прогулки разбиты на комфортные блоки.`;

  return { week_start: ctx.weekStart, title, summary, days };
}

const UNSAFE_VALSALVA_RE = /присед|станов|штанга|пресс|скручиван|планк|вело|гребл|выпад|тяж[её]л\p{L}*\s+вес|натуж/iu;
const UNSAFE_HEAT_RE = /виит|hiit|табат|интервал|спринт|бег|до отказа|берпи|бёрпи|скакалк/iu;
const UNSAFE_JOINTS_RE = /прыжк|берпи|бёрпи|скакалк|бег|глубок\p{L}*\s+растяж|шпагат|баллист|выпад/iu;
const PLACEHOLDER_RE = /заменено ради безопасности/i;

export function enforcePlanConstraints(plan: WorkoutPlanPayload, ctx: CoachContext): WorkoutPlanPayload {
  const walkingOnly = normalizeEquipment(ctx.profile.equipment) === "walking_only";
  const venue = effectiveVenue(ctx);
  const med =
    ctx.medicalGuidance ??
    analyzeMedicalProfile(ctx.profile.medical_conditions, ctx.profile.medical_notes, ctx.medicalFlags || "", ctx.healthState || "calm");

  const usedIds = new Set<string>();
  const days = plan.days.map((day, dayIndex) => {
    let stripped = false;
    let sessions: WorkoutSession[] = [];

    for (let sIdx = 0; sIdx < day.sessions.length; sIdx++) {
      const raw = day.sessions[sIdx];
      const text = `${raw.title} ${raw.notes}`;
      const matched = findExerciseById(raw.exercise_id) || findExerciseByTitle(raw.title);

      const isWalkingViolation =
        walkingOnly &&
        (raw.kind === "strength" ||
          raw.kind === "cardio" ||
          /силов|круг|гантел|штанга|отжиман|присед|выпад|планк|тренаж|пресс|берпи|бёрпи|скакалк|подтягиван|бег|прыжк|зал|кроссфит|табат/i.test(text));
      if (isWalkingViolation) {
        stripped = true;
        continue;
      }

      const unsafeValsalva = med.flags.noValsalva && UNSAFE_VALSALVA_RE.test(text);
      const unsafeHeat = med.flags.noOverheating && UNSAFE_HEAT_RE.test(text);
      const unsafeJoints = med.flags.protectJoints && UNSAFE_JOINTS_RE.test(text);
      const unsafeCatalog = matched ? !isExerciseSafe(matched, med.flags) : false;
      const isPlaceholder = PLACEHOLDER_RE.test(text);

      if (unsafeValsalva || unsafeHeat || unsafeJoints || unsafeCatalog || isPlaceholder) {
        stripped = true;
        const safeKind: WorkoutKind = med.flags.noOverheating || unsafeValsalva ? "walk" : "mobility";
        const replacement = pickSafeReplacement(usedIds, med.flags, venue, safeKind);
        usedIds.add(replacement.id);
        const noteParts: string[] = [];
        if (med.flags.noValsalva) noteParts.push("ровный выдох без задержки дыхания");
        if (med.flags.noOverheating) noteParts.push("прохладный темп и паузы отдыха");
        if (med.flags.protectJoints) noteParts.push("стабилизация и средняя амплитуда");
        sessions.push(sessionFromExercise(replacement, raw.key || `s${sIdx}`, dayIndex, noteParts.join(", ")));
        continue;
      }

      const cleanedTitle = sanitizeRussianText(raw.title);
      let cleanedNotes = sanitizeRussianText(raw.notes);
      if (med.flags.postMealPause && raw.kind === "mobility" && !/после еды/i.test(cleanedNotes)) {
        cleanedNotes = `${cleanedNotes ? `${cleanedNotes} ` : ""}Пауза после еды от 90 мин.`.trim();
      }
      const stepsHint = raw.kind === "walk" ? walkStepsRange(raw.duration_min).label : raw.steps_hint ?? null;
      if (matched) usedIds.add(matched.id);
      sessions.push({
        ...raw,
        id: raw.id || `d${dayIndex}-${raw.key || `s${sIdx}`}`,
        exercise_id: matched?.id ?? raw.exercise_id ?? null,
        title: cleanedTitle,
        notes: cleanedNotes,
        steps_hint: stepsHint,
        breathing_plan: matched?.breathingPlan ?? raw.breathing_plan ?? null,
      });
    }

    if (!sessions.length) {
      const replacement = pickSafeReplacement(usedIds, med.flags, venue, "walk");
      usedIds.add(replacement.id);
      sessions = [
        sessionFromExercise(
          replacement,
          `walk-${dayIndex}`,
          dayIndex,
          `Дневная цель: ${formatRuRange(ctx.stepsGoalMin, ctx.stepsGoalMax)} шагов.`,
        ),
      ];
    }

    const cleanFocus = stripped ? DAY_FOCUS_POOL[dayIndex % DAY_FOCUS_POOL.length] : sanitizeRussianText(day.focus || DAY_FOCUS_POOL[dayIndex % DAY_FOCUS_POOL.length]);
    return {
      ...day,
      weekday: sanitizeRussianText(day.weekday || weekdayLabel(day.date)),
      focus: cleanFocus,
      sessions,
    };
  });

  return {
    week_start: plan.week_start,
    title: sanitizeRussianText(plan.title || "План на неделю"),
    summary: sanitizeRussianText(plan.summary || ""),
    days,
  };
}

export function parseWorkoutPlan(raw: unknown, weekStart: string, ctx?: CoachContext): WorkoutPlanPayload {
  const data = typeof raw === "string" ? extractJsonObject(raw) : raw;
  if (!data || typeof data !== "object") throw new Error("invalid_plan");
  const obj = data as Record<string, unknown>;
  const daysRaw = Array.isArray(obj.days) ? obj.days : [];
  const days: WorkoutDayPlan[] = daysRaw.slice(0, 7).map((day, index) => {
    const row = (day ?? {}) as Record<string, unknown>;
    const date = typeof row.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(row.date) ? row.date : addDaysIso(weekStart, index);
    const sessionsRaw = Array.isArray(row.sessions) ? row.sessions : [];
    const sessions: WorkoutSession[] = sessionsRaw.map((s, sIndex) => {
      const item = (s ?? {}) as Record<string, unknown>;
      const kind = String(item.kind || "walk") as WorkoutKind;
      return {
        id: `d${index}-${String(item.key || `s${sIndex + 1}`)}`,
        key: String(item.key || `s${sIndex + 1}`),
        exercise_id: typeof item.exercise_id === "string" ? item.exercise_id : null,
        title: sanitizeRussianText(String(item.title || "Прогулка")),
        kind: ["walk", "strength", "mobility", "recovery", "cardio"].includes(kind) ? kind : "walk",
        duration_min: Math.max(5, Number(item.duration_min) || 25),
        notes: sanitizeRussianText(String(item.notes || "")),
      };
    });
    return {
      date,
      weekday: sanitizeRussianText(String(row.weekday || weekdayLabel(date))),
      focus: sanitizeRussianText(String(row.focus || DAY_FOCUS_POOL[index % DAY_FOCUS_POOL.length])),
      sessions: sessions.length ? sessions : [sessionFromExercise(findExerciseById("walk_calm_30")!, `walk-${index}`, index)],
    };
  });
  while (days.length < 7) {
    const idx = days.length;
    const date = addDaysIso(weekStart, idx);
    days.push({
      date,
      weekday: weekdayLabel(date),
      focus: DAY_FOCUS_POOL[idx % DAY_FOCUS_POOL.length],
      sessions: [sessionFromExercise(findExerciseById("walk_calm_30")!, `walk-${idx}`, idx)],
    });
  }
  const parsed: WorkoutPlanPayload = {
    week_start: weekStart,
    title: sanitizeRussianText(String(obj.title || "План на неделю")),
    summary: sanitizeRussianText(String(obj.summary || "")),
    days,
  };
  return ctx ? enforcePlanConstraints(parsed, ctx) : parsed;
}

export function demoCoachAdvice(
  ctx: CoachContext & {
    remainingKcal: number;
    remainingProtein: number;
    remainingFat: number;
    remainingCarbs: number;
    eatenList?: string;
    allergies?: string;
  },
): string {
  const name = ctx.displayName || "друг";
  const med = ctx.medicalGuidance ?? analyzeMedicalProfile(ctx.profile.medical_conditions, ctx.profile.medical_notes, ctx.medicalFlags || "");
  const alreadyHasEggs = /яйц|омлет|яичниц/i.test(ctx.eatenList || "");
  const allergyDairy = med.flags.avoidHighFodmapDairy || med.flags.gentleGi || /молок|лактоз|творог/i.test(ctx.allergies || "");

  if (needsRecovery(ctx)) {
    return `${name}, сегодня лучше бережно: сон или энергия просят спокойного темпа. Подойдут тёплый ужин без спешки и короткая прогулка.`;
  }
  if (ctx.holidayMode) {
    return `Включён режим поддержки. Спокойно записывай еду без ограничений и держись комфортного шага на день.`;
  }
  if (ctx.remainingProtein > 20) {
    const idea = allergyDairy
      ? alreadyHasEggs
        ? "индейка, куриная грудка или белая рыба на пару"
        : "варёные яйца, индейка или белая рыба на пару"
      : alreadyHasEggs
        ? "творог, греческий йогурт или куриная грудка"
        : "творог, яйца или запечённая курица";
    const gentleNote = med.flags.gentleGi ? " Лучше небольшой тёплой порцией без острого и жареного." : "";
    return `До цели по белку осталось около ${Math.round(ctx.remainingProtein)} г (ещё ${Math.max(0, Math.round(ctx.remainingKcal))} ккал и ${Math.max(0, Math.round(ctx.remainingFat))} г жиров). Хорошо подойдут ${idea}.${gentleNote}`;
  }
  if (ctx.remainingKcal > 220) {
    const garnish = med.flags.gentleGi ? "тушёные овощи (кабачок, морковь) с рисом или овсянкой" : "лёгкий гарнир с овощами или фрукт";
    return `По белку почти порядок, осталось около ${Math.round(ctx.remainingKcal)} ккал (жиры ${Math.max(0, Math.round(ctx.remainingFat))} г, углеводы ${Math.max(0, Math.round(ctx.remainingCarbs))} г). Подойдёт ${garnish}.`;
  }
  if (ctx.remainingKcal < -100) {
    return `Сегодня получилось чуть выше цели (${Math.round(ctx.avgKcal)} ккал) — это нормально, просто продолжай в своём спокойном ритме.`;
  }
  return `Баланс дня собран: ${Math.round(ctx.avgKcal)} ккал съедено, цель ${ctx.stepsGoalMin.toLocaleString("ru-RU")}–${ctx.stepsGoalMax.toLocaleString("ru-RU")} шагов. Отличный ритм!`;
}

export const PLAN_SYSTEM_PROMPT = `Ты — внимательный тренер SmartCal. Составь недельный план движения на 7 дней в строгом JSON.

Жёсткие правила:
1. Пиши СТРОГО на чистом русском языке. Запрещены любые английские слова (никаких gentle, Mobility, longer loop, leisure, workout).
2. Отвечай ТОЛЬКО валидным JSON без markdown.
3. НЕ вписывай сегодняшние данные сна, энергии, настроения или крепатуры внутрь карточек дней недели (адаптация на сегодня показывается отдельно).
4. Строго соблюдай выбранный инвентарь:
   - Если «только ходьба» — НИКАКИХ силовых кругов, отжиманий, приседаний и зала, только прогулки и лёгкая растяжка.
   - Если «свой вес дома» — только упражнения без инвентаря и ходьба.
5. Используй цели шагов ТОЧНО из полей «Шаги от / до» профиля. Не выдумывай другие цифры.
6. Не пиши расплывчатых ссылок вроде «повтор вчерашнего круга» — всегда явно называй упражнения дня.
7. Строго учитывай травмы, ограничения, заболевания, состояния и медпоказатели из профиля: при проблемах с коленями, спиной или суставами исключи прыжки и ударную нагрузку; при гипертонии, проблемах с сердцем, анемии/низком ферритине, диабете, варикозе или обострениях снижай интенсивность, избегай задержек дыхания, натуживания и высокоинтенсивных интервалов. Не ставь диагнозы и не назначай лечение.

Формат:
{
  "title": "string",
  "summary": "string",
  "days": [
    {
      "date": "YYYY-MM-DD",
      "weekday": "пн",
      "focus": "string",
      "sessions": [
        { "key": "walk", "title": "string", "kind": "walk|strength|mobility|recovery|cardio", "duration_min": 30, "notes": "string" }
      ]
    }
  ]
}`;

export function planUserPrompt(ctx: CoachContext): string {
  const med = ctx.medicalGuidance ?? analyzeMedicalProfile(ctx.profile.medical_conditions, ctx.profile.medical_notes, ctx.medicalFlags || "");
  const medBlock = formatMedicalGuidanceForPrompt(med, "workout");
  return `Имя: ${ctx.displayName}
Неделя с: ${ctx.weekStart}
Цели: ${Math.round(ctx.kcalTarget)} ккал, белок ${Math.round(ctx.proteinTarget)} г, шаги строго ${ctx.stepsGoalMin}–${ctx.stepsGoalMax}
Среднее за реальные дни (${ctx.loggedDays} дн.): ${Math.round(ctx.avgKcal)} ккал, белок ${Math.round(ctx.avgProtein)} г, шаги ${ctx.avgSteps != null ? Math.round(ctx.avgSteps) : "пока нет"}
Тренд веса (кг, минус = снижение): ${ctx.weightTrendKg ?? "мало данных"}
Режим поддержки/праздников: ${ctx.holidayMode ? "да" : "нет"}
Подготовка: ${ctx.profile.fitness_level === "advanced" ? "опытный" : ctx.profile.fitness_level === "intermediate" ? "средний" : "новичок"}
Инвентарь: ${equipmentRuLabel(ctx.profile.equipment)}
Темп: ${ctx.profile.preferred_pace === "steady" ? "ровный" : ctx.profile.preferred_pace === "moderate" ? "умеренный" : "мягкий"}
Ограничения и травмы: ${ctx.profile.injuries || "нет"}; ${ctx.profile.constraints_notes || ""}
Заболевания, состояния и медпоказатели (строго учитывать при подборе нагрузки): ${ctx.medicalFlags || "не указаны"}
${medBlock ? `\n${medBlock}` : ""}
${ctx.cyclePhaseLabel ? `Контекст цикла: ${ctx.cyclePhaseLabel}` : ""}`.trim();
}
