import {
  DAY_FOCUS_POOL,
  filterSafeExercises,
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
import { TRAINING_FOCUS_LABEL } from "./context";
import { analyzeMedicalProfile, formatMedicalGuidanceForPrompt, type MedicalGuidance } from "./medical-rules";
import { extractJsonObject } from "./recognition";
import { sanitizeRussianText } from "./sanitize";
import type {
  Equipment,
  GoalMode,
  HealthCheckin,
  HealthProfile,
  HealthState,
  TrainingFocus,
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
  goalNote?: string | null;
  venue?: TrainingVenue;
  trainingFocus?: TrainingFocus | string;
  weatherSummary?: string;
  recoveryMetrics?: string;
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

function venueFormatLabel(venue: TrainingVenue, eq: ReturnType<typeof normalizeEquipment>): string {
  if (venue === "gym") return "тренажёрный зал";
  if (venue === "home") return "дома";
  if (venue === "outdoor") return "улица и шаги";
  return eq === "walking_only" ? "только ходьба" : "смешанный формат (дом и улица)";
}

function buildCoachRationaleTail(ctx: CoachContext, focus: TrainingFocus): string {
  const parts: string[] = [];
  const focusLabel = TRAINING_FOCUS_LABEL[focus] || TRAINING_FOCUS_LABEL.full_body;
  parts.push(`Фокус цели: ${focusLabel.toLowerCase()}`);
  if (ctx.loggedDays > 0 && ctx.avgKcal > 0) {
    parts.push(`питание за 7 дн. около ${Math.round(ctx.avgKcal)} ккал и ${Math.round(ctx.avgProtein)} г белка`);
  }
  if (ctx.weightTrendKg != null) {
    parts.push(`тренд веса ${ctx.weightTrendKg > 0 ? "+" : ""}${ctx.weightTrendKg} кг`);
  }
  if (ctx.checkin?.sleep_hours != null) {
    parts.push(`сон ${ctx.checkin.sleep_hours} ч`);
  }
  if (ctx.weatherSummary) {
    parts.push(`учтена погода`);
  }
  return parts.length ? `${parts.join(", ")}.` : "";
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

function combineNotesWithInjuries(profile: Pick<HealthProfile, "medical_notes" | "injuries">): string {
  return [profile.medical_notes || "", profile.injuries || ""].filter((s) => s.trim()).join("\n");
}

export function demoWorkoutPlan(ctx: CoachContext): WorkoutPlanPayload {
  const eq = normalizeEquipment(ctx.profile.equipment);
  const venue = effectiveVenue(ctx);
  const isGymVenue = venue === "gym";
  const walkingOnly = (eq === "walking_only" && venue !== "gym" && venue !== "home") || venue === "outdoor";
  const trainingFocus = (ctx.trainingFocus || ctx.profile.training_focus || "full_body") as TrainingFocus;
  const venueLabel = venueFormatLabel(venue, eq);
  const med =
    ctx.medicalGuidance ??
    analyzeMedicalProfile(
      ctx.profile.medical_conditions,
      combineNotesWithInjuries(ctx.profile),
      ctx.medicalFlags || "",
      ctx.healthState || "calm",
    );
  const constraintsText = `${ctx.profile.injuries} ${ctx.profile.constraints_notes} ${ctx.medicalFlags || ""}`;
  const inActiveFlare = ctx.healthState === "flare" || med.flags.flareMode;
  const gentleMedical =
    med.flags.noOverheating ||
    med.flags.noValsalva ||
    med.flags.fatigable ||
    /гипертон|давлен|сердц|аритм|анем|ферритин|астм|диабет|варикоз|головокруж/i.test(constraintsText);
  const hasBreathingCue =
    med.flags.noValsalva ||
    med.profiles.some((p) => p.id === "hemorrhoids") ||
    /гипертон|давлен|сердц|аритм/i.test(constraintsText);
  const hasCoolingCue = med.flags.heatSensitive || med.flags.noOverheating;
  const pauseNote = med.flags.postMealPause ? "Пауза после еды от 90 мин." : "";
  const coolNote = med.flags.noOverheating
    ? "Прохладный темп, вода и паузы отдыха."
    : hasCoolingCue
      ? "Вода рядом, комфортный прохладный темп."
      : "";
  const breathSafetyNote = hasBreathingCue ? "Ровный выдох, без задержки дыхания и натуживания." : "";
  const stepsLabel = `${formatRuRange(ctx.stepsGoalMin, ctx.stepsGoalMax)} шагов`;
  const rationaleTail = buildCoachRationaleTail(ctx, trainingFocus);
  const recoveryMode = steepDeficit(ctx) || inActiveFlare;
  const martialArtsMode =
    !gentleMedical &&
    !recoveryMode &&
    !walkingOnly &&
    !med.flags.protectJoints &&
    !med.flags.ironDeficiency &&
    (trainingFocus === "martial_arts" ||
      /карате|каратэ|единоборств|бокс|кикбокс|тхэквондо|дзюдо|самбо|мма|борьб|татами/iu.test(
        `${ctx.profile.constraints_notes || ""} ${ctx.goalNote || ""}`,
      ));
  const gymSplitMode = !martialArtsMode && !walkingOnly && !inActiveFlare && isGymVenue;
  const athleticMode =
    !martialArtsMode &&
    !gymSplitMode &&
    !gentleMedical &&
    !recoveryMode &&
    !walkingOnly &&
    !med.flags.protectJoints &&
    !med.flags.ironDeficiency &&
    (ctx.profile.fitness_level === "intermediate" ||
      ctx.profile.fitness_level === "advanced" ||
      eq === "home_gear" ||
      ctx.goalMode === "gain" ||
      ctx.profile.preferred_pace === "steady" ||
      venue === "home");

  const usedIds = new Set<string>();
  const pick = (kind: WorkoutKind, preferredVenue: TrainingVenue = venue, preferAthletic = false): ExerciseItem => {
    const chosen = pickSafeReplacement(usedIds, med.flags, preferredVenue, kind, preferAthletic);
    usedIds.add(chosen.id);
    return chosen;
  };
  const pickPreferred = (ids: string[], fallbackKind: WorkoutKind, preferredVenue: TrainingVenue = venue): ExerciseItem => {
    for (const id of ids) {
      const ex = findExerciseById(id);
      if (!ex || usedIds.has(ex.id)) continue;
      if (preferredVenue !== "mixed" && !ex.venues.includes(preferredVenue)) continue;
      if (!isExerciseSafe(ex, med.flags)) continue;
      usedIds.add(ex.id);
      return ex;
    }
    return pick(fallbackKind, preferredVenue, true);
  };

  if (martialArtsMode) {
    const walkExForBlocks = pick("walk", venue);
    const buildWalks = (dayIndex: number, hasOtherWorkout: boolean, note = "Спокойный шаг для восстановления.") => {
      const blocks = splitWalkBlocks(ctx.stepsGoalMin, { gentle: false, flare: false, hasOtherWorkout });
      return buildDayWalkSessions(walkExForBlocks, dayIndex, blocks, note);
    };
    const shoulderSafe = med.flags.protectShoulder;
    const days: WorkoutDayPlan[] = [];
    for (let i = 0; i < 7; i++) {
      const date = addDaysIso(ctx.weekStart, i);
      const weekday = weekdayLabel(date);
      if (i === 0) {
        const mobEx = pickPreferred(["ma_hip_mobility_90_90", "mobility_ankle_hip"], "mobility", venue);
        const balEx = pickPreferred(["ma_single_leg_rdl_reach", "balance_single_leg_support"], "strength", venue);
        const coreEx = pickPreferred(["gym_pallof_press", "core_deadbug_controlled"], "strength", venue);
        days.push({
          date,
          weekday,
          focus: "Таз, баланс и кор",
          sessions: [
            sessionFromExercise(mobEx, "ma-mon-mob", i, "Мягкая работа без рывков, ровное дыхание."),
            sessionFromExercise(balEx, "ma-mon-bal", i, "Устойчивая стопа и ровный таз."),
            sessionFromExercise(coreEx, "ma-mon-core", i, "Контроль корпуса без задержки дыхания."),
          ],
        });
      } else if (i === 1) {
        const rotEx = pickPreferred(["ma_thoracic_rotation_open", "thoracic_open_wall"], "mobility", venue);
        days.push({
          date,
          weekday,
          focus: "Восстановление и ротация",
          sessions: [
            ...buildWalks(i, true, "Спокойный шаг после основной тренировки, вода рядом."),
            sessionFromExercise(rotEx, "ma-tue-rot", i, "Сними зажим с грудного отдела и спины."),
          ],
        });
      } else if (i === 2) {
        const legList = shoulderSafe
          ? ["gym_leg_press", "home_reverse_lunge", "home_split_squat_bw", "gym_leg_extension_machine", "chair_squat_controlled"]
          : ["home_reverse_lunge", "home_split_squat_bw", "gym_leg_press", "gym_goblet_squat"];
        const legEx = pickPreferred(legList, "strength", venue);
        const footEx = pickPreferred(["ma_ankle_footwork_hops_low", "walk_calm_20", "walk_home_15"], "cardio", venue);
        days.push({
          date,
          weekday,
          focus: "Ноги и работа стоп",
          sessions: [
            sessionFromExercise(legEx, "ma-wed-leg", i, "Уверенный рабочий темп, запас 1-2 повтора."),
            sessionFromExercise(footEx, "ma-wed-foot", i, "Лёгкий тихий шаг на передней трети стопы."),
          ],
        });
      } else if (i === 3) {
        const mobEx = shoulderSafe
          ? pickPreferred(["band_external_rotation", "scapula_squeeze"], "mobility", venue)
          : pickPreferred(["gym_face_pull", "band_external_rotation", "scapula_squeeze"], "strength", venue);
        const recEx = pickPreferred(["scapula_squeeze", "neck_shoulders_release"], "mobility", venue);
        days.push({
          date,
          weekday,
          focus: "Стабильность и осанка",
          sessions: [
            sessionFromExercise(mobEx, "ma-thu-stab", i, "Спокойный контроль лопаток без перегруза."),
            sessionFromExercise(recEx, "ma-thu-rec", i, "Плечи вниз от ушей, ровный выдох."),
          ],
        });
      } else if (i === 4) {
        const shiftEx = pickPreferred(["ma_cossack_shift_controlled", "mobility_ankle_hip"], "mobility", venue);
        const coreEx = pickPreferred(["core_deadbug_controlled", "gym_pallof_press"], "strength", venue);
        const calfEx = pickPreferred(["gym_calf_raise_machine", "heel_raise_support"], "strength", venue);
        days.push({
          date,
          weekday,
          focus: "Стойки, кор и устойчивость",
          sessions: [
            sessionFromExercise(shiftEx, "ma-fri-shift", i, "Полная опора стопы и плавный перенос веса."),
            sessionFromExercise(coreEx, "ma-fri-core", i, "Медленный контроль поясницы и выдоха."),
            sessionFromExercise(calfEx, "ma-fri-calf", i, "Чёткая пауза внизу и наверху."),
          ],
        });
      } else if (i === 5) {
        days.push({
          date,
          weekday,
          focus: "Прогулка и ритм шагов",
          sessions: buildWalks(i, false, "Разгрузочный шаг и свежий воздух."),
        });
      } else {
        const recEx = pickPreferred(["breath_box_calm", "breath_exhale_long"], "recovery", "home");
        days.push({
          date,
          weekday,
          focus: "Восстановление",
          sessions: [sessionFromExercise(recEx, "ma-sun-rec", i, "Отдых и спокойное дыхание перед новой неделей.")],
        });
      }
    }
    return {
      week_start: ctx.weekStart,
      title: "ОФП и мобильность (единоборства)",
      summary: `Формат: ${venueLabel}. Дополнительная программа под регулярные тренировки: подвижность таза и грудного отдела, кор, баланс, работа стоп и восстановление без перегруза ног. Шаги: ${stepsLabel}. ${rationaleTail}`.trim(),
      days: days.map((d, idx) => ({
        ...d,
        coach_note:
          d.coach_note ||
          (idx === 0
            ? "Закладываем мобильность таза и антиротационную устойчивость кора."
            : idx === 1 || idx === 5
              ? "Разгрузочный шаг и подвижность для восстановления между тренировками."
              : idx === 6
                ? "Восстановление нервной системы и дыхания перед новой неделей."
                : "Развиваем опору стоп и стабильность корпуса без лишней усталости."),
      })),
    };
  }

  if (gymSplitMode) {
    const gymVenue: TrainingVenue = "gym";
    const pace =
      ctx.profile.preferred_pace === "steady" || ctx.profile.preferred_pace === "gentle"
        ? ctx.profile.preferred_pace
        : "moderate";
    const slotCount = pace === "steady" ? 6 : pace === "gentle" ? 4 : 5;
    const paceTag =
      pace === "steady" ? "На максимум (прогресс)" : pace === "gentle" ? "Лайт (восстановление)" : "Рабочий (обычный)";
    const walkExForBlocks = pickPreferred(["walk_treadmill_25", "walk_calm_30", "walk_cool_25"], "walk", gymVenue);
    const walkPaceNote =
      pace === "steady"
        ? "Бодрый темп, держи пульс в рабочей зоне, можно лёгкий уклон."
        : pace === "gentle"
          ? "Лайт-темп для восстановления и ровного самочувствия."
          : "Уверенный рабочий шаг на дорожке или улице, стабильный ритм.";
    const buildWalks = (dayIndex: number, hasOtherWorkout: boolean, note = walkPaceNote) => {
      const blocks = splitWalkBlocks(ctx.stepsGoalMin, { gentle: gentleMedical || pace === "gentle", flare: false, hasOtherWorkout });
      return buildDayWalkSessions(walkExForBlocks, dayIndex, blocks, [note, coolNote, pauseNote].filter(Boolean).join(" "));
    };

    const pickGymSlot = (candidates: string[], dayUsed: Set<string>, weekUsed: Set<string>): ExerciseItem | null => {
      for (const allowWeekReuse of [false, true]) {
        for (const id of candidates) {
          const ex = findExerciseById(id);
          if (!ex || dayUsed.has(ex.id)) continue;
          if (!allowWeekReuse && weekUsed.has(ex.id)) continue;
          if (!ex.venues.includes("gym") && !ex.venues.includes("mixed")) continue;
          if (!isExerciseSafe(ex, med.flags)) continue;
          dayUsed.add(ex.id);
          weekUsed.add(ex.id);
          return ex;
        }
      }
      const pool = filterSafeExercises(med.flags, "gym", "strength").sort(
        (a, b) => Number(b.level === "athletic") - Number(a.level === "athletic"),
      );
      for (const allowWeekReuse of [false, true]) {
        const hit = pool.find((ex) => !dayUsed.has(ex.id) && (allowWeekReuse || !weekUsed.has(ex.id)));
        if (hit) {
          dayUsed.add(hit.id);
          weekUsed.add(hit.id);
          return hit;
        }
      }
      return null;
    };

    type GymSlotSpec = { candidates: string[]; durationMin?: number; note?: string };
    type GymDaySpec = { focus: string; coach_note?: string; slots: GymSlotSpec[] };

    let title = "Силовая неделя и прогрессия";
    let summary = `Формат: ${venueLabel}, режим «${paceTag}». Три силовых дня в зале (пн, ср, пт) по ${slotCount} упражнений, между ними дорожка и мобильность. Шаги: ${stepsLabel}. ${rationaleTail}`.trim();
    let monSpec: GymDaySpec;
    let wedSpec: GymDaySpec;
    let friSpec: GymDaySpec;
    const softCue = [breathSafetyNote, coolNote].filter(Boolean).join(" ");
    const steadyBoost = pace === "steady" ? "Плотная работа в темпе, контролируй технику и прогрессию." : "";

    if (med.flags.protectShoulder) {
      title = "Силовая неделя: ноги, кор и баланс";
      summary = `Формат: ${venueLabel}, режим «${paceTag}». Акцент на силу ног, ягодиц, кора и стабильность верха спины в зале (пн, ср, пт). Шаги: ${stepsLabel}. ${rationaleTail}`.trim();
      monSpec = {
        focus: "Сила ног и квадрицепсы",
        slots: [
          { candidates: ["gym_leg_press", "gym_leg_extension_machine", "home_split_squat_bw"], durationMin: 12, note: "Уверенный рабочий темп, без замка в коленях." },
          { candidates: ["gym_leg_extension_machine", "home_split_squat_bw", "chair_squat_controlled"], durationMin: 11, note: "Ровный выдох на усилии, отдых 75-90 с." },
          { candidates: ["home_split_squat_bw", "home_reverse_lunge", "seated_leg_ext_iso"], durationMin: 11, note: "Контроль колена и плавная негативная фаза." },
          { candidates: ["gym_calf_raise_machine", "heel_raise_support"], durationMin: 9, note: "Пауза в нижней и верхней точке." },
          { candidates: ["gym_pallof_press", "core_deadbug_controlled"], durationMin: 9, note: "Плотный контроль корпуса без натуживания." },
          { candidates: ["band_side_step", "gym_leg_curl_seated"], durationMin: 9, note: "Стабильность таза и контроль темпа." },
        ],
      };
      wedSpec = {
        focus: "Кор, баланс и стабилизация лопатки",
        slots: [
          { candidates: ["core_deadbug_controlled", "gym_pallof_press"], durationMin: 10, note: "Медленный контроль поясницы и выдоха." },
          { candidates: ["band_external_rotation"], durationMin: 10, note: "Лёгкая лента и только комфортная амплитуда." },
          { candidates: ["scapula_squeeze"], durationMin: 9, note: "Плечи вниз от ушей, мягкий контроль." },
          { candidates: ["ma_single_leg_rdl_reach", "balance_single_leg_support"], durationMin: 11, note: "Устойчивая стопа и ровный таз." },
          { candidates: ["band_side_step", "side_lying_clamshell"], durationMin: 10, note: "Плавное движение без рывков корпусом." },
          { candidates: ["gym_calf_raise_machine", "heel_raise_support"], durationMin: 9, note: "Устойчивая опора стопы." },
        ],
      };
      friSpec = {
        focus: "Ягодицы, задняя цепь и опора",
        slots: [
          { candidates: ["gym_hip_thrust", "glute_bridge_gentle", "gym_leg_curl_seated"], durationMin: 12, note: "Сильный выжим через пятки без прогиба поясницы." },
          { candidates: ["gym_leg_curl_seated", "gym_leg_curl_lying"], durationMin: 11, note: "Контролируемое возвращение веса 2 секунды." },
          { candidates: ["gym_leg_curl_lying", "gym_back_extension", "side_lying_clamshell"], durationMin: 10, note: "Таз плотно прижат к опоре." },
          { candidates: ["gym_back_extension", "home_reverse_lunge", "heel_raise_support"], durationMin: 10, note: "Ровная спина, работа от ягодиц." },
          { candidates: ["home_reverse_lunge", "heel_raise_support", "band_side_step"], durationMin: 10, note: "До лёгкого жжения без отказа." },
          { candidates: ["gym_pallof_press", "core_deadbug_controlled"], durationMin: 9, note: "Контроль корпуса на выдохе." },
        ],
      };
    } else if (med.flags.protectJoints) {
      title = "Силовая неделя: ягодицы, верх тела и кор";
      summary = `Формат: ${venueLabel}, режим «${paceTag}». 3-дневный сплит в зале (пн, ср, пт) с акцентом на ягодицы, заднюю цепь, спину и кор без ударной нагрузки и глубоких приседов. Шаги: ${stepsLabel}. ${rationaleTail}`.trim();
      monSpec = {
        focus: "Ягодицы, задняя цепь и кор",
        slots: [
          { candidates: ["gym_hip_thrust", "gym_leg_curl_seated"], durationMin: 12, note: "Стабильная стопа и комфортная амплитуда без боли." },
          { candidates: ["gym_leg_curl_seated", "band_side_step"], durationMin: 11, note: "Плавное сгибание без резкого разгибания колена." },
          { candidates: ["gym_calf_raise_machine", "heel_raise_support"], durationMin: 9, note: "Контроль голеностопа без пружины." },
          { candidates: ["band_side_step", "side_lying_clamshell"], durationMin: 10, note: "Стабилизация таза и коленей." },
          { candidates: ["gym_pallof_press", "core_deadbug_controlled"], durationMin: 10, note: "Ровный выдох, таз и плечи зафиксированы." },
          { candidates: ["gym_back_extension", "side_lying_clamshell"], durationMin: 9, note: "Плавная работа задней цепи без рывков." },
        ],
      };
      wedSpec = {
        focus: "Спина, плечи и осанка",
        slots: [
          { candidates: ["gym_lat_pulldown", "gym_assisted_pullup"], durationMin: 11, note: "Начинай тягу с опускания лопаток." },
          { candidates: ["gym_seated_row_machine", "gym_chest_supported_row"], durationMin: 11, note: "Ровная спина, пауза 1 с в пике." },
          { candidates: ["gym_chest_supported_row", "incline_dumbbell_row"], durationMin: 10, note: "Без раскачивания поясницей." },
          { candidates: ["gym_face_pull", "gym_rear_delt_fly"], durationMin: 9, note: "Комфортная амплитуда, плечи внизу." },
          { candidates: ["gym_lateral_raise", "scapula_squeeze"], durationMin: 9, note: "Рабочий вес, плавный подъём." },
          { candidates: ["gym_biceps_curl", "gym_hammer_curl"], durationMin: 9, note: "Локти у боков, чёткий контроль." },
        ],
      };
      friSpec = {
        focus: "Задняя цепь, руки и стабилизация",
        slots: [
          { candidates: ["gym_leg_curl_lying", "gym_leg_curl_seated"], durationMin: 11, note: "Без переразгибания в нижней точке." },
          { candidates: ["side_lying_clamshell", "band_side_step"], durationMin: 10, note: "Средняя контролируемая амплитуда." },
          { candidates: ["gym_biceps_curl", "gym_hammer_curl"], durationMin: 10, note: "Локти у боков, без раскачки." },
          { candidates: ["gym_triceps_rope_pushdown", "gym_arms_superset"], durationMin: 10, note: "Плечи опущены, ровный выдох." },
          { candidates: ["core_deadbug_controlled", "gym_pallof_press"], durationMin: 10, note: "Контролируемый темп 3-1-2." },
          { candidates: ["gym_rear_delt_fly", "scapula_squeeze"], durationMin: 9, note: "Осанка и стабильность плечевого пояса." },
        ],
      };
    } else if (gentleMedical) {
      title = "Силовая неделя в зале (контроль дыхания и темпа)";
      summary = `Формат: ${venueLabel}, режим «${paceTag}». Три силовых дня в зале (пн, ср, пт) на тренажёрах и блоках с ровным дыханием и паузами 90 с. Шаги: ${stepsLabel}. ${rationaleTail}`.trim();
      const safeTail = [breathSafetyNote || "Ровный выдох на усилии, без задержки дыхания.", "Пауза отдыха 90 с.", coolNote].filter(Boolean).join(" ");
      monSpec = {
        focus: "Грудь, плечи и трицепс (тренажёры)",
        slots: [
          { candidates: ["gym_chest_press_machine", "gym_incline_db_press"], durationMin: 11, note: safeTail },
          { candidates: ["gym_incline_db_press", "gym_pec_deck_fly"], durationMin: 11, note: safeTail },
          { candidates: ["gym_pec_deck_fly", "gym_chest_press_machine"], durationMin: 9, note: safeTail },
          { candidates: ["gym_lateral_raise", "gym_rear_delt_fly"], durationMin: 9, note: safeTail },
          { candidates: ["gym_triceps_rope_pushdown", "gym_arms_superset"], durationMin: 9, note: safeTail },
          { candidates: ["gym_face_pull", "scapula_squeeze"], durationMin: 9, note: safeTail },
        ],
      };
      wedSpec = {
        focus: "Спина, задняя дельта и бицепс",
        slots: [
          { candidates: ["gym_lat_pulldown", "gym_assisted_pullup"], durationMin: 11, note: safeTail },
          { candidates: ["gym_seated_row_machine", "gym_chest_supported_row"], durationMin: 11, note: safeTail },
          { candidates: ["gym_chest_supported_row", "incline_dumbbell_row"], durationMin: 10, note: safeTail },
          { candidates: ["gym_face_pull", "gym_rear_delt_fly"], durationMin: 9, note: safeTail },
          { candidates: ["gym_biceps_curl", "gym_hammer_curl"], durationMin: 9, note: safeTail },
          { candidates: ["gym_rear_delt_fly", "gym_hammer_curl"], durationMin: 9, note: safeTail },
        ],
      };
      friSpec = {
        focus: "Ноги без осевой нагрузки и кор",
        slots: [
          { candidates: ["gym_leg_extension_machine", "seated_leg_ext_iso"], durationMin: 11, note: safeTail },
          { candidates: ["gym_leg_curl_seated", "gym_leg_curl_lying"], durationMin: 11, note: safeTail },
          { candidates: ["gym_leg_curl_lying", "gym_back_extension"], durationMin: 10, note: safeTail },
          { candidates: ["gym_calf_raise_machine", "heel_raise_support"], durationMin: 9, note: safeTail },
          { candidates: ["gym_pallof_press", "core_deadbug_controlled"], durationMin: 10, note: safeTail },
          { candidates: ["band_side_step", "gym_back_extension"], durationMin: 9, note: safeTail },
        ],
      };
    } else {
      const isBeginner = ctx.profile.fitness_level === "beginner";
      const chestDaySpec: GymDaySpec = {
        focus: "Грудь, плечи и трицепс",
        coach_note: "Фокус на жимовую силу верха тела с полным контролем лопаток и плеч.",
        slots: [
          { candidates: isBeginner ? ["gym_chest_press_machine", "gym_barbell_bench_press"] : ["gym_barbell_bench_press", "gym_incline_db_press"], durationMin: pace === "steady" ? 12 : 11, note: [pace === "steady" ? "4 рабочих подхода с прогрессией, запас 1-2 повтора." : "Запас 1-2 повтора, лопатки собраны.", softCue].filter(Boolean).join(" ") },
          { candidates: ["gym_incline_db_press", "gym_chest_press_machine"], durationMin: 10, note: ["Локти около 45 градусов к корпусу.", softCue].filter(Boolean).join(" ") },
          { candidates: ["gym_pec_deck_fly", "gym_dips_machine"], durationMin: 9, note: "Чёткое сведение с паузой 1 с." },
          { candidates: ["gym_overhead_db_press", "gym_lateral_raise"], durationMin: 10, note: ["Без прогиба в пояснице.", steadyBoost || softCue].filter(Boolean).join(" ") },
          { candidates: ["gym_lateral_raise", "gym_face_pull"], durationMin: 9, note: "Плавный подъём в плоскости лопатки." },
          { candidates: ["gym_triceps_rope_pushdown", "gym_arms_superset"], durationMin: 9, note: "Локти зафиксированы у рёбер." },
        ],
      };
      const backDaySpec: GymDaySpec = {
        focus: "Спина, задняя дельта и бицепс",
        coach_note: "Развиваем ширину и толщину спины, снимаем сутулость и укрепляем руки.",
        slots: [
          { candidates: ["gym_lat_pulldown", "gym_assisted_pullup"], durationMin: pace === "steady" ? 12 : 10, note: [pace === "steady" ? "4 подхода, тяни к верхней груди от лопаток." : "Тяни к верхней груди, начиная с лопаток.", softCue].filter(Boolean).join(" ") },
          { candidates: ["gym_chest_supported_row", "gym_seated_row_machine"], durationMin: 10, note: "Грудь прижата к упору, без рывков." },
          { candidates: ["incline_dumbbell_row", "gym_seated_row_machine"], durationMin: 10, note: ["Веди гантель к тазу с ровной спиной.", steadyBoost || softCue].filter(Boolean).join(" ") },
          { candidates: ["gym_rear_delt_fly", "gym_face_pull"], durationMin: 9, note: "Акцент на заднюю поверхность плеч." },
          { candidates: ["gym_face_pull", "scapula_squeeze"], durationMin: 8, note: "Разводи кисти у лба для осанки." },
          { candidates: ["gym_biceps_curl", "gym_hammer_curl"], durationMin: 9, note: "Полный контроль негативной фазы." },
        ],
      };
      const legsDaySpec: GymDaySpec = {
        focus: "Ноги, ягодицы и кор",
        coach_note: "Базовая сила нижней половины тела, стабильный таз и плотный кор.",
        slots: [
          { candidates: isBeginner ? ["gym_goblet_squat", "gym_leg_press"] : ["gym_barbell_squat", "gym_goblet_squat"], durationMin: pace === "steady" ? 12 : 11, note: [pace === "steady" ? "4 рабочих подхода, полная стопа на опоре." : "Полная стопа на опоре, колени по носкам.", softCue].filter(Boolean).join(" ") },
          { candidates: ["gym_rdl_dumbbell", "gym_hip_thrust"], durationMin: 10, note: ["Отводи таз назад с прямой спиной.", softCue].filter(Boolean).join(" ") },
          { candidates: ["gym_leg_press", "gym_bulgarian_split_squat"], durationMin: 10, note: ["Без выключения коленей в замок.", steadyBoost].filter(Boolean).join(" ") },
          { candidates: ["gym_leg_curl_seated", "gym_leg_curl_lying"], durationMin: 9, note: "Плавный возврат 2 с." },
          { candidates: ["gym_calf_raise_machine", "heel_raise_support"], durationMin: 8, note: "Секундная пауза в нижней точке." },
          { candidates: ["gym_pallof_press", "gym_captains_chair_knee_raise", "gym_cable_crunch"], durationMin: 10, note: ["Ровный выдох и плотный контроль корпуса.", softCue].filter(Boolean).join(" ") },
        ],
      };
      const glutesSpec: GymDaySpec = {
        focus: "Ягодицы и задняя цепь",
        coach_note: "Главный акцент недели на ягодичные и бицепс бедра с полным контролем таза.",
        slots: [
          { candidates: ["gym_hip_thrust", "glute_bridge_gentle"], durationMin: 12, note: "Целевая проработка ягодиц, выжим через пятки без прогиба поясницы." },
          { candidates: ["gym_rdl_dumbbell", "gym_back_extension"], durationMin: 11, note: "Растяжение задней поверхности бедра и ягодиц с прямой спиной." },
          { candidates: ["gym_bulgarian_split_squat", "gym_leg_press"], durationMin: 10, note: "Толчок опорной пяткой для глубокой нагрузки на ягодицу." },
          { candidates: ["gym_leg_curl_seated", "gym_leg_curl_lying"], durationMin: 9, note: "Изоляция бицепса бедра с плавным возвратом 2 с." },
          { candidates: ["band_side_step", "side_lying_clamshell"], durationMin: 8, note: "Средняя ягодичная для стабильности таза и формы бедра." },
          { candidates: ["gym_calf_raise_machine", "gym_pallof_press"], durationMin: 8, note: "Завершающий контроль стопы и кора." },
        ],
      };
      const postureSpec: GymDaySpec = {
        focus: "Спина, лопатки и осанка",
        coach_note: "Приоритет на раскрытие плеч, укрепление ромбовидных мышц и здоровую спину.",
        slots: [
          { candidates: ["gym_lat_pulldown", "gym_assisted_pullup"], durationMin: 11, note: "Включаем широчайшие с опускания лопаток." },
          { candidates: ["gym_chest_supported_row", "gym_seated_row_machine"], durationMin: 11, note: "Толщина середины спины без перегруза поясницы." },
          { candidates: ["incline_dumbbell_row", "gym_seated_row_machine"], durationMin: 10, note: "Фиксация лопатки в пике на 1 с для осанки." },
          { candidates: ["gym_face_pull", "gym_rear_delt_fly"], durationMin: 9, note: "Компенсируем сидячую позу, укрепляем внешние ротаторы плеча." },
          { candidates: ["gym_rear_delt_fly", "scapula_squeeze"], durationMin: 9, note: "Разворот плеч назад без задирания трапеций." },
          { candidates: ["gym_back_extension", "core_deadbug_controlled"], durationMin: 9, note: "Укрепляем разгибатели спины и глубокий кор." },
        ],
      };
      const coreFatlossSpec: GymDaySpec = {
        focus: "Всё тело, кор и расход энергии",
        coach_note: "Многосуставной темп + прицельная работа на пресс для высокого расхода калорий.",
        slots: [
          { candidates: ["gym_goblet_squat", "gym_leg_press"], durationMin: 11, note: "Крупные мышцы ног дают максимальный метаболический отклик." },
          { candidates: ["gym_chest_press_machine", "gym_incline_db_press"], durationMin: 10, note: "Плотный рабочий ритм на верх тела без пауз-затяжек." },
          { candidates: ["gym_lat_pulldown", "gym_seated_row_machine"], durationMin: 10, note: "Подключаем всю спину для осанки и энергозатрат." },
          { candidates: ["gym_pallof_press", "core_deadbug_controlled"], durationMin: 9, note: "Глубокий кор и поперечная мышца живота без нагрузки на шею." },
          { candidates: ["gym_captains_chair_knee_raise", "gym_cable_crunch"], durationMin: 9, note: "Прицельный акцент на прямую мышцу живота на выдохе." },
          { candidates: ["gym_rdl_dumbbell", "band_side_step"], durationMin: 9, note: "Завершаем задней цепью и стабильностью таза." },
        ],
      };
      const armsExtraSpec: GymDaySpec = {
        focus: "Верх тела, руки и рельеф",
        coach_note: "Прицельный объём на бицепс, трицепс и дельты на фоне подтягивания спины.",
        slots: [
          { candidates: ["gym_lat_pulldown", "gym_chest_supported_row"], durationMin: 10, note: "Разогреваем спину и сгибатели без перегруза локтей." },
          { candidates: ["gym_incline_db_press", "gym_dips_machine"], durationMin: 10, note: "Верх груди и трицепс в акцентированной амплитуде." },
          { candidates: ["gym_biceps_curl", "gym_hammer_curl"], durationMin: 10, note: "Изоляция бицепса с контролем негативной фазы 2 с." },
          { candidates: ["gym_triceps_rope_pushdown", "gym_arms_superset"], durationMin: 10, note: "Полное разгибание локтя для тонуса задней поверхности руки." },
          { candidates: ["gym_hammer_curl", "gym_lateral_raise"], durationMin: 9, note: "Брахиалис и средняя дельта для рельефа плечевого пояса." },
          { candidates: ["gym_rear_delt_fly", "gym_face_pull"], durationMin: 9, note: "Баланс задней дельты ради здоровых плеч." },
        ],
      };

      if (trainingFocus === "glutes_legs") {
        monSpec = glutesSpec;
        wedSpec = backDaySpec;
        friSpec = legsDaySpec;
      } else if (trainingFocus === "chest_arms") {
        monSpec = chestDaySpec;
        wedSpec = legsDaySpec;
        friSpec = armsExtraSpec;
      } else if (trainingFocus === "back_posture") {
        monSpec = postureSpec;
        wedSpec = legsDaySpec;
        friSpec = { ...backDaySpec, focus: "Тяги, осанка и руки" };
      } else if (trainingFocus === "core_fatloss") {
        monSpec = coreFatlossSpec;
        wedSpec = { ...legsDaySpec, focus: "Ноги, ягодицы и пресс" };
        friSpec = { ...backDaySpec, focus: "Спина, дельты и кор" };
      } else {
        monSpec = chestDaySpec;
        wedSpec = backDaySpec;
        friSpec = legsDaySpec;
      }
    }

    const days: WorkoutDayPlan[] = [];
    const buildGymDay = (dayIndex: number, date: string, weekday: string, spec: GymDaySpec): WorkoutDayPlan => {
      const dayUsed = new Set<string>();
      const sessions: WorkoutSession[] = [];
      spec.slots.slice(0, slotCount).forEach((slot, idx) => {
        const ex = pickGymSlot(slot.candidates, dayUsed, usedIds);
        if (!ex) return;
        const dur =
          pace === "gentle" && slot.durationMin ? Math.max(8, slot.durationMin - 2) : slot.durationMin;
        sessions.push(
          sessionFromExercise(ex, `gym-d${dayIndex}-${idx + 1}`, dayIndex, slot.note || softCue, dur),
        );
      });
      return { date, weekday, focus: spec.focus, coach_note: spec.coach_note ?? null, sessions };
    };

    for (let i = 0; i < 7; i++) {
      const date = addDaysIso(ctx.weekStart, i);
      const weekday = weekdayLabel(date);
      if (i === 0) {
        days.push(buildGymDay(i, date, weekday, monSpec));
      } else if (i === 1) {
        const mobEx = pickPreferred(["ma_hip_mobility_90_90", "mobility_ankle_hip"], "mobility", gymVenue);
        days.push({
          date,
          weekday,
          focus: "Шаги и мобильность таза",
          coach_note: "Между силовыми добираем шаги и раскрываем тазобедренные суставы для лучшей амплитуды.",
          sessions: [
            ...buildWalks(i, true, walkPaceNote),
            sessionFromExercise(mobEx, "gym-mob-tue", i, ["Плавная амплитуда без боли.", pauseNote].filter(Boolean).join(" ")),
          ],
        });
      } else if (i === 2) {
        days.push(buildGymDay(i, date, weekday, wedSpec));
      } else if (i === 3) {
        const mobEx = pickPreferred(["ma_thoracic_rotation_open", "thoracic_open_wall", "scapula_squeeze"], "mobility", gymVenue);
        const canIntervals = pace === "steady" && !med.flags.noOverheating && !med.flags.protectJoints && !med.flags.noValsalva;
        const cardioSessions = canIntervals
          ? [sessionFromExercise(pickPreferred(["cardio_brisk_intervals", "walk_treadmill_25"], "cardio", gymVenue), "gym-cardio-thu", i, "Бодрый темп, держи пульс в рабочей зоне.")]
          : buildWalks(i, true, walkPaceNote);
        days.push({
          date,
          weekday,
          focus: "Дорожка и грудной отдел",
          coach_note: "Аэробная поддержка выносливости и снятие напряжения с грудного отдела перед пятницей.",
          sessions: [
            ...cardioSessions,
            sessionFromExercise(mobEx, "gym-mob-thu", i, ["Раскрой грудной отдел и сними зажим со спины.", pauseNote].filter(Boolean).join(" ")),
          ],
        });
      } else if (i === 4) {
        days.push(buildGymDay(i, date, weekday, friSpec));
      } else if (i === 5) {
        const mobEx = pickPreferred(["mobility_ankle_hip", "neck_shoulders_release"], "mobility", gymVenue);
        days.push({
          date,
          weekday,
          focus: "Прогулка и подвижность",
          coach_note: "Спокойный восстановительный шаг для кровотока и лёгкости в суставах.",
          sessions: [
            ...buildWalks(i, false, walkPaceNote),
            sessionFromExercise(mobEx, "gym-mob-sat", i, "Подвижность суставов в комфортной амплитуде."),
          ],
        });
      } else {
        const recEx = pickPreferred(["breath_box_calm", "breath_exhale_long"], "recovery", "home");
        const neckEx = pickPreferred(["neck_shoulders_release", "posture_chin_tuck"], "mobility", "home");
        days.push({
          date,
          weekday,
          focus: "Лёгкое восстановление",
          coach_note: "Перезагрузка нервной системы и дыхания к новой силовой неделе.",
          sessions: [
            sessionFromExercise(recEx, "gym-rec-sun", i, "Восстановление нервной системы и дыхание перед новой неделей."),
            sessionFromExercise(neckEx, "gym-neck-sun", i, "Сними напряжение с шеи и плеч."),
          ],
        });
      }
    }

    return { week_start: ctx.weekStart, title, summary, days };
  }

  if (athleticMode) {
    const walkExForBlocks = pick("walk", venue);
    const buildWalks = (dayIndex: number, hasOtherWorkout: boolean, note = "Спокойный темп, ровное дыхание.") => {
      const blocks = splitWalkBlocks(ctx.stepsGoalMin, { gentle: false, flare: false, hasOtherWorkout });
      return buildDayWalkSessions(walkExForBlocks, dayIndex, blocks, note);
    };
    const isHomeOnly = venue === "home" || eq !== "gym";
    const strengthVenue: TrainingVenue = venue === "home" ? "home" : venue;
    const days: WorkoutDayPlan[] = [];

    if (med.flags.protectShoulder) {
      const shoulderNote = "Уверенный рабочий темп, контроль техники и ровное дыхание.";
      for (let i = 0; i < 7; i++) {
        const date = addDaysIso(ctx.weekStart, i);
        const weekday = weekdayLabel(date);
        if (i === 0) {
          const ex1 = pickPreferred(
            ["gym_leg_press", "gym_leg_curl_seated", "gym_leg_extension_machine", "home_reverse_lunge", "home_split_squat_bw", "chair_squat_controlled"],
            "strength",
            venue,
          );
          const ex2 = pickPreferred(
            ["gym_leg_curl_seated", "gym_leg_extension_machine", "home_split_squat_bw", "home_reverse_lunge", "chair_squat_controlled"],
            "strength",
            venue,
          );
          const ex3 = pickPreferred(
            ["gym_leg_extension_machine", "home_reverse_lunge", "home_split_squat_bw", "chair_squat_controlled", "glute_bridge_gentle"],
            "strength",
            venue,
          );
          days.push({
            date,
            weekday,
            focus: "Сила ног",
            sessions: [
              sessionFromExercise(ex1, "ath-leg-1", i, shoulderNote),
              sessionFromExercise(ex2, "ath-leg-2", i, "Ровный выдох на усилии, отдых 75-90 с."),
              sessionFromExercise(ex3, "ath-leg-3", i, "Контроль колена и плавная негативная фаза."),
            ],
          });
        } else if (i === 1) {
          const mobEx = pickPreferred(["mobility_ankle_hip"], "mobility", venue);
          days.push({
            date,
            weekday,
            focus: "Шаги и подвижность",
            sessions: [
              ...buildWalks(i, true, "Разгоняем восстановление ног спокойным шагом."),
              sessionFromExercise(mobEx, "mob-tue", i, "Без резких рывков."),
            ],
          });
        } else if (i === 2) {
          const coreEx = pickPreferred(["gym_pallof_press", "core_deadbug_controlled"], "strength", venue);
          const rotEx = pickPreferred(["band_external_rotation"], "strength", venue);
          const scapEx = pickPreferred(["scapula_squeeze"], "mobility", venue);
          days.push({
            date,
            weekday,
            focus: "Кор и стабилизация лопатки",
            sessions: [
              sessionFromExercise(coreEx, "core-wed", i, "Плотный контроль корпуса без натуживания."),
              sessionFromExercise(rotEx, "rot-wed", i, "Лёгкая лента и только комфортная амплитуда."),
              sessionFromExercise(scapEx, "scap-wed", i, "Плечи вниз от ушей, мягкий контроль."),
            ],
          });
        } else if (i === 3) {
          const mobEx = pickPreferred(["thoracic_open_wall"], "mobility", venue);
          const cardioSessions = isHomeOnly
            ? buildWalks(i, true, "Лёгкая домашняя ходьба для ритма дня.")
            : [sessionFromExercise(pickPreferred(["cardio_brisk_intervals"], "cardio", venue), "cardio-thu", i, "Управляемый темп, плечи расслаблены.")];
          days.push({
            date,
            weekday,
            focus: "Кардио и грудной отдел",
            sessions: [...cardioSessions, sessionFromExercise(mobEx, "mob-thu", i, "Средняя комфортная амплитуда.")],
          });
        } else if (i === 4) {
          const ex1 = pickPreferred(
            ["gym_hip_thrust", "home_reverse_lunge", "home_split_squat_bw", "glute_bridge_gentle", "heel_raise_support", "band_side_step", "gym_leg_extension_machine"],
            "strength",
            venue,
          );
          const ex2 = pickPreferred(
            ["gym_calf_raise_machine", "home_split_squat_bw", "glute_bridge_gentle", "heel_raise_support", "band_side_step", "home_reverse_lunge", "gym_leg_extension_machine"],
            "strength",
            venue,
          );
          const ex3 = pickPreferred(
            ["gym_pallof_press", "glute_bridge_gentle", "heel_raise_support", "band_side_step", "home_reverse_lunge", "side_lying_clamshell", "gym_leg_extension_machine"],
            "strength",
            venue,
          );
          days.push({
            date,
            weekday,
            focus: "Ноги и устойчивость",
            sessions: [
              sessionFromExercise(ex1, "ath-low-1", i, shoulderNote),
              sessionFromExercise(ex2, "ath-low-2", i, "Уверенный темп, ровный корпус."),
              sessionFromExercise(ex3, "ath-low-3", i, "До лёгкого жжения без отказа."),
            ],
          });
        } else if (i === 5) {
          days.push({
            date,
            weekday,
            focus: "Прогулка и ритм шагов",
            sessions: buildWalks(i, false, "Спокойная прогулка для восстановления и расхода энергии."),
          });
        } else {
          const recEx = pickPreferred(["breath_box_calm", "breath_exhale_long"], "recovery", "home");
          days.push({
            date,
            weekday,
            focus: "Восстановление",
            sessions: [sessionFromExercise(recEx, "rec-sun", i, "Свободное дыхание без задержек и напряжения.")],
          });
        }
      }
      return {
        week_start: ctx.weekStart,
        title: "Силовая неделя: ноги, кор и баланс",
        summary: `Формат: ${venueLabel}. Акцент на силу ног, кор, выносливость и стабильность верха спины. Шаги: ${stepsLabel}. ${rationaleTail}`.trim(),
        days: days.map((d) => ({
          ...d,
          coach_note: d.coach_note || "Соблюдаем щадящую нагрузку на верх плеча и уверенный темп для ног и кора.",
        })),
      };
    }

    const athUpperPool = isHomeOnly
      ? trainingFocus === "back_posture"
        ? ["home_pullup_or_inv_row", "towel_row_standing", "scapula_squeeze", "home_pushup_full"]
        : trainingFocus === "chest_arms"
          ? ["home_pushup_full", "home_pike_pushup", "home_bench_dips", "home_pullup_or_inv_row"]
          : ["home_pushup_full", "home_pullup_or_inv_row", "home_pike_pushup", "towel_row_standing"]
      : ["gym_incline_db_press", "gym_lat_pulldown", "gym_overhead_db_press", "gym_seated_row_machine", "home_pushup_full"];
    const athLowerPool = isHomeOnly
      ? trainingFocus === "glutes_legs"
        ? ["glute_bridge_gentle", "home_reverse_lunge", "home_split_squat_bw", "band_side_step"]
        : trainingFocus === "core_fatloss"
          ? ["core_deadbug_controlled", "home_split_squat_bw", "home_reverse_lunge", "glute_bridge_gentle"]
          : ["home_reverse_lunge", "home_split_squat_bw", "core_deadbug_controlled", "glute_bridge_gentle"]
      : ["gym_goblet_squat", "gym_rdl_dumbbell", "core_deadbug_controlled", "gym_leg_press"];
    const athFullPool = isHomeOnly
      ? trainingFocus === "glutes_legs"
        ? ["home_split_squat_bw", "glute_bridge_gentle", "heel_raise_support", "band_side_step"]
        : trainingFocus === "back_posture"
          ? ["towel_row_standing", "scapula_squeeze", "thoracic_open_wall", "glute_bridge_gentle"]
          : trainingFocus === "core_fatloss"
            ? ["core_deadbug_controlled", "home_pushup_full", "home_reverse_lunge", "glute_bridge_gentle"]
            : ["home_bench_dips", "glute_bridge_gentle", "scapula_squeeze", "heel_raise_support"]
      : ["gym_bulgarian_split_squat", "gym_face_pull", "gym_arms_superset", "gym_chest_press_machine"];

    for (let i = 0; i < 7; i++) {
      const date = addDaysIso(ctx.weekStart, i);
      const weekday = weekdayLabel(date);
      if (i === 0) {
        const monPool = trainingFocus === "glutes_legs" ? athLowerPool : athUpperPool;
        const ex1 = pickPreferred(monPool, "strength", strengthVenue);
        const ex2 = pickPreferred(monPool, "strength", strengthVenue);
        const ex3 = pickPreferred(monPool, "strength", strengthVenue);
        days.push({
          date,
          weekday,
          focus: trainingFocus === "glutes_legs" ? "Ягодицы и ноги дома" : trainingFocus === "back_posture" ? "Спина и осанка" : "Сила верха тела",
          coach_note:
            trainingFocus === "glutes_legs"
              ? "Задаём тонус ягодицам и бедрам в начале недели с полным контролем техники."
              : "Укрепляем верх тела и осанку без перегрузки поясницы.",
          sessions: [
            sessionFromExercise(ex1, "ath-up-1", i, "Запас 1-2 повтора, контролируй технику."),
            sessionFromExercise(ex2, "ath-up-2", i, "Начинай движение с контроля корпуса и лопаток."),
            sessionFromExercise(ex3, "ath-up-3", i, "Ровный выдох на усилии, пауза 75-90 с."),
          ],
        });
      } else if (i === 1) {
        const mobEx = pickPreferred(["mobility_ankle_hip"], "mobility", strengthVenue);
        days.push({
          date,
          weekday,
          focus: "Шаги и подвижность",
          coach_note: "Восстановительный шаг и мягкая мобильность для кровотока и лёгкости.",
          sessions: [
            ...buildWalks(i, true, "Активное восстановление между силовыми днями."),
            sessionFromExercise(mobEx, "mob-tue", i, "Раскрой голеностоп и тазобедренные суставы."),
          ],
        });
      } else if (i === 2) {
        const wedPool = trainingFocus === "glutes_legs" ? athUpperPool : athLowerPool;
        const ex1 = pickPreferred(wedPool, "strength", strengthVenue);
        const ex2 = pickPreferred(wedPool, "strength", strengthVenue);
        const ex3 = pickPreferred(["core_deadbug_controlled", ...wedPool], "strength", strengthVenue);
        days.push({
          date,
          weekday,
          focus: trainingFocus === "glutes_legs" ? "Верх тела и осанка" : trainingFocus === "core_fatloss" ? "Кор, ноги и темп" : "Сила ног и кор",
          coach_note: "Балансируем неделю работой на кор и опорную силу ног.",
          sessions: [
            sessionFromExercise(ex1, "ath-low-1", i, "Стабильная стопа и ровная спина."),
            sessionFromExercise(ex2, "ath-low-2", i, "Плавная негативная фаза 3 секунды."),
            sessionFromExercise(ex3, "ath-low-3", i, "Плотный контроль корпуса без прогиба."),
          ],
        });
      } else if (i === 3) {
        const mobEx = pickPreferred(["thoracic_open_wall"], "mobility", strengthVenue);
        const cardioSessions = isHomeOnly
          ? buildWalks(i, true, "Поддерживающий шаг для выносливости.")
          : [sessionFromExercise(pickPreferred(["cardio_brisk_intervals"], "cardio", strengthVenue), "cardio-thu", i, "Управляемые интервалы бодрой ходьбы.")];
        days.push({
          date,
          weekday,
          focus: "Кардио и подвижность",
          coach_note: "Поддерживаем аэробный расход энергии и раскрываем грудной отдел.",
          sessions: [...cardioSessions, sessionFromExercise(mobEx, "mob-thu", i, "Сними напряжение с грудного отдела.")],
        });
      } else if (i === 4) {
        const ex1 = pickPreferred(athFullPool, "strength", strengthVenue);
        const ex2 = pickPreferred(athFullPool, "strength", strengthVenue);
        const ex3 = pickPreferred(athFullPool, "strength", strengthVenue);
        days.push({
          date,
          weekday,
          focus: trainingFocus === "chest_arms" ? "Руки, грудь и тонус" : "Всё тело и прогрессия",
          coach_note: "Закрепляем целевой фокус недели умеренным рабочим объёмом.",
          sessions: [
            sessionFromExercise(ex1, "ath-fb-1", i, "Рабочий вес с чёткой амплитудой."),
            sessionFromExercise(ex2, "ath-fb-2", i, "Контроль лопаток и плечевого пояса."),
            sessionFromExercise(ex3, "ath-fb-3", i, "Ровный ритм, без рывков корпусом."),
          ],
        });
      } else if (i === 5) {
        days.push({
          date,
          weekday,
          focus: "Прогулка и ритм шагов",
          coach_note: "Спокойный добор недельной активности на свежем воздухе или в комфортном ритме.",
          sessions: buildWalks(i, false, "Свободная прогулка для восстановления и расхода энергии."),
        });
      } else {
        const recEx = pickPreferred(["breath_box_calm", "breath_exhale_long"], "recovery", "home");
        days.push({
          date,
          weekday,
          focus: "Восстановление",
          coach_note: "Снижаем стресс и восстанавливаем дыхательный ритм перед новой неделей.",
          sessions: [sessionFromExercise(recEx, "rec-sun", i, "Отдых и спокойное дыхание перед новой неделей.")],
        });
      }
    }
    return {
      week_start: ctx.weekStart,
      title: "Силовая неделя и прогрессия",
      summary: `Формат: ${venueLabel}. Три силовых дня (пн, ср, пт) с прогрессией, между ними подвижность, кардио и шаги ${stepsLabel}. ${rationaleTail}`.trim(),
      days,
    };
  }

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
    ? `Формат: ${venueLabel}. План только на ходьбу блоками по 15-30 мин, без силовых и зала. Ориентир дня с бытовыми шагами: ${stepsLabel}. ${rationaleTail}`.trim()
    : `Формат: ${venueLabel}. Дневная цель с бытовыми шагами: ${stepsLabel}. Прогулки разбиты на комфортные блоки. ${rationaleTail}`.trim();

  return {
    week_start: ctx.weekStart,
    title,
    summary,
    days: days.map((d, idx) => ({
      ...d,
      coach_note:
        d.coach_note ||
        (idx === 6
          ? "День спокойного восстановления и выравнивания дыхания."
          : walkingOnly
            ? "Набираем шаги комфортными прогулочными блоками без спешки."
            : "Поддерживаем регулярность движения без лишней перегрузки."),
    })),
  };
}

const UNSAFE_VALSALVA_RE = /натуж|вальсальв|задержк.*дыхан|станов.*тяг|присед.*со.*штангой|жим.*ногами.*тяж|тяж[её]л.*жим.*л[её]жа|скручиван.*с.*весом/iu;
const UNSAFE_HEAT_RE = /виит|hiit|табат|интервал|спринт|бег|до отказа|берпи|бёрпи|скакалк/iu;
const UNSAFE_JOINTS_RE = /прыжк|берпи|бёрпи|скакалк|бег|глубок\p{L}*\s+растяж|глубок\p{L}*\s+присед|шпагат|баллист|выпад/iu;
const UNSAFE_SHOULDER_RE = /жим\p{L}*\s+над\s+голов|армейск|брусь|отжиман\p{L}*\s+(?:от\s+пола|уголком)|подтягиван|жим\s+л[её]жа|тяга\s+верхн|махи\s+гантел|бабочк|сведени\p{L}*\s+рук|бицепс|трицепс|гравитрон/iu;
const PLACEHOLDER_RE = /заменено ради безопасности/i;

export function enforcePlanConstraints(plan: WorkoutPlanPayload, ctx: CoachContext): WorkoutPlanPayload {
  const venue = effectiveVenue(ctx);
  const walkingOnly =
    (normalizeEquipment(ctx.profile.equipment) === "walking_only" && venue !== "gym" && venue !== "home") ||
    venue === "outdoor";
  const med =
    ctx.medicalGuidance ??
    analyzeMedicalProfile(
      ctx.profile.medical_conditions,
      combineNotesWithInjuries(ctx.profile),
      ctx.medicalFlags || "",
      ctx.healthState || "calm",
    );
  const inActiveFlare = ctx.healthState === "flare" || med.flags.flareMode;

  const usedIds = new Set<string>();
  const days = plan.days.map((day, dayIndex) => {
    let stripped = false;
    let sessions: WorkoutSession[] = [];

    for (let sIdx = 0; sIdx < day.sessions.length; sIdx++) {
      const raw = day.sessions[sIdx];
      const text = `${raw.title} ${raw.notes}`;
      const negatedItem =
        "(?:задержк\\p{L}*\\s+дыхан\\p{L}*|натуживан\\p{L}*|(?:(?:глубок\\p{L}*|тяж[её]л\\p{L}*)\\s+)?приседани\\p{L}*|осевой\\s+нагрузк\\p{L}*)";
      const affirmativeText = text.replace(
        new RegExp(`без\\s+${negatedItem}(?:\\s*(?:,|и)\\s*${negatedItem})*`, "giu"),
        "",
      );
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

      const unsafeValsalva = med.flags.noValsalva && UNSAFE_VALSALVA_RE.test(affirmativeText);
      const unsafeSaddle = med.flags.noSaddle && /вело|сайкл|гребл/iu.test(affirmativeText);
      const unsafeHeat = med.flags.noOverheating && UNSAFE_HEAT_RE.test(affirmativeText);
      const unsafeJoints = med.flags.protectJoints && UNSAFE_JOINTS_RE.test(affirmativeText);
      const unsafeShoulder = med.flags.protectShoulder && UNSAFE_SHOULDER_RE.test(affirmativeText);
      const unsafeCatalog = matched ? !isExerciseSafe(matched, med.flags) : false;
      const isPlaceholder = PLACEHOLDER_RE.test(text);

      if (unsafeValsalva || unsafeSaddle || unsafeHeat || unsafeJoints || unsafeShoulder || unsafeCatalog || isPlaceholder) {
        stripped = true;
        const keepGymStrength = venue === "gym" && raw.kind === "strength" && !inActiveFlare && !walkingOnly;
        const shoulderOnly =
          unsafeShoulder && !unsafeValsalva && !unsafeSaddle && !unsafeHeat && !unsafeJoints && !med.flags.noOverheating && !med.flags.noValsalva;
        const safeKind: WorkoutKind =
          keepGymStrength || shoulderOnly
            ? "strength"
            : med.flags.noOverheating || unsafeValsalva || unsafeSaddle
              ? "walk"
              : "mobility";
        const preferAthletic =
          keepGymStrength ||
          (shoulderOnly &&
            !med.flags.protectJoints &&
            !med.flags.ironDeficiency &&
            (ctx.profile.fitness_level === "intermediate" ||
              ctx.profile.fitness_level === "advanced" ||
              venue === "gym" ||
              normalizeEquipment(ctx.profile.equipment) === "gym" ||
              ctx.goalMode === "gain"));
        let replacement = pickSafeReplacement(usedIds, med.flags, venue, safeKind, preferAthletic);
        if (keepGymStrength && replacement.kind !== "strength") {
          const gymPool = filterSafeExercises(med.flags, "gym", "strength");
          if (gymPool.length) replacement = gymPool[sIdx % gymPool.length];
        }
        usedIds.add(replacement.id);
        const noteParts: string[] = [];
        if (med.flags.protectShoulder) noteParts.push("акцент на ноги, кор и стабильность лопатки");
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
      coach_note: day.coach_note ? sanitizeRussianText(day.coach_note) : null,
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
      coach_note: typeof row.coach_note === "string" && row.coach_note.trim() ? sanitizeRussianText(row.coach_note.trim()) : null,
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
  const med =
    ctx.medicalGuidance ??
    analyzeMedicalProfile(
      ctx.profile.medical_conditions,
      combineNotesWithInjuries(ctx.profile),
      ctx.medicalFlags || "",
      ctx.healthState || "calm",
    );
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
  const med =
    ctx.medicalGuidance ??
    analyzeMedicalProfile(
      ctx.profile.medical_conditions,
      combineNotesWithInjuries(ctx.profile),
      ctx.medicalFlags || "",
      ctx.healthState || "calm",
    );
  const medBlock = formatMedicalGuidanceForPrompt(med, "workout");
  return `Имя: ${ctx.displayName}
Неделя с: ${ctx.weekStart}
Цели: ${Math.round(ctx.kcalTarget)} ккал, белок ${Math.round(ctx.proteinTarget)} г, шаги строго ${ctx.stepsGoalMin}–${ctx.stepsGoalMax}
Среднее за реальные дни (${ctx.loggedDays} дн.): ${Math.round(ctx.avgKcal)} ккал, белок ${Math.round(ctx.avgProtein)} г, шаги ${ctx.avgSteps != null ? Math.round(ctx.avgSteps) : "пока нет"}
Тренд веса (кг, минус = снижение): ${ctx.weightTrendKg ?? "мало данных"}
Режим поддержки/праздников: ${ctx.holidayMode ? "да" : "нет"}
Подготовка: ${ctx.profile.fitness_level === "advanced" ? "опытный" : ctx.profile.fitness_level === "intermediate" ? "средний" : "новичок"}
Инвентарь: ${equipmentRuLabel(ctx.profile.equipment)}
Темп: ${ctx.profile.preferred_pace === "steady" ? "На максимум (прогресс)" : ctx.profile.preferred_pace === "moderate" ? "Рабочий (обычный)" : "Лайт (восстановление)"}
Ограничения и травмы: ${ctx.profile.injuries || "нет"}; ${ctx.profile.constraints_notes || ""}
Заболевания, состояния и медпоказатели (строго учитывать при подборе нагрузки): ${ctx.medicalFlags || "не указаны"}
${medBlock ? `\n${medBlock}` : ""}
${ctx.cyclePhaseLabel ? `Контекст цикла: ${ctx.cyclePhaseLabel}` : ""}`.trim();
}
