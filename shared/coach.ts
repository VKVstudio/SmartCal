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
  isLateEvening?: boolean;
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

  const restDay = (
    date: string,
    weekday: string,
    focus = "День полного отдыха",
    coachNote = "Полный отдых от тренировок: фокус на сон 7,5–8 часов, воду и норму белка для восстановления.",
  ): WorkoutDayPlan => ({
    date,
    weekday,
    focus,
    coach_note: coachNote,
    is_rest: true,
    sessions: [],
  });
  const lateEveningRestNote =
    "Уже поздний вечер — спокойно отдохни и выспись, первую полную тренировку начнём завтра.";
  const focusedWalkMinutes = (gentle: boolean): number => {
    if (gentle) return 25;
    const est = Math.round(Math.max(0, ctx.stepsGoalMin - 1200) / 85 / 5) * 5;
    return Math.min(35, Math.max(25, est || 30));
  };

  if (martialArtsMode) {
    const walkExForBlocks = pick("walk", venue);
    const buildFocusedWalk = (dayIndex: number, note = "Спокойный шаг для восстановления.") => [
      sessionFromExercise(walkExForBlocks, `walk-${dayIndex}`, dayIndex, note, focusedWalkMinutes(false)),
    ];
    const shoulderSafe = med.flags.protectShoulder;
    const buildMaDay = (templateIdx: number, date: string, weekday: string, dayIdx: number): WorkoutDayPlan => {
      if (templateIdx === 0) {
        const mobEx = pickPreferred(["ma_hip_mobility_90_90", "mobility_ankle_hip"], "mobility", venue);
        const balEx = pickPreferred(["ma_single_leg_rdl_reach", "balance_single_leg_support"], "strength", venue);
        const coreEx = pickPreferred(["gym_pallof_press", "core_deadbug_controlled"], "strength", venue);
        return {
          date,
          weekday,
          focus: "Таз, баланс и кор",
          coach_note: "Закладываем мобильность таза и антиротационную устойчивость кора.",
          sessions: [
            sessionFromExercise(mobEx, "ma-mon-mob", dayIdx, "Мягкая работа без рывков, ровное дыхание."),
            sessionFromExercise(balEx, "ma-mon-bal", dayIdx, "Устойчивая стопа и ровный таз."),
            sessionFromExercise(coreEx, "ma-mon-core", dayIdx, "Контроль корпуса без задержки дыхания."),
          ],
        };
      }
      if (templateIdx === 1) {
        const rotEx = pickPreferred(["ma_thoracic_rotation_open", "thoracic_open_wall"], "mobility", venue);
        return {
          date,
          weekday,
          focus: "Восстановление и ротация",
          coach_note: "Разгрузочный шаг и подвижность грудного отдела между тренировками.",
          sessions: [
            ...buildFocusedWalk(dayIdx, "Спокойный шаг после основной тренировки, вода рядом."),
            sessionFromExercise(rotEx, "ma-tue-rot", dayIdx, "Сними зажим с грудного отдела и спины."),
          ],
        };
      }
      if (templateIdx === 2) {
        const legList = shoulderSafe
          ? ["gym_leg_press", "home_reverse_lunge", "home_split_squat_bw", "gym_leg_extension_machine", "chair_squat_controlled"]
          : ["home_reverse_lunge", "home_split_squat_bw", "gym_leg_press", "gym_goblet_squat"];
        const legEx = pickPreferred(legList, "strength", venue);
        const footEx = pickPreferred(["ma_ankle_footwork_hops_low", "walk_calm_20", "walk_home_15"], "cardio", venue);
        return {
          date,
          weekday,
          focus: "Ноги и работа стоп",
          coach_note: "Развиваем опору стоп и взрывную лёгкость без перегруза коленей.",
          sessions: [
            sessionFromExercise(legEx, "ma-wed-leg", dayIdx, "Уверенный рабочий темп, запас 1-2 повтора."),
            sessionFromExercise(footEx, "ma-wed-foot", dayIdx, "Лёгкий тихий шаг на передней трети стопы."),
          ],
        };
      }
      if (templateIdx === 3) {
        const mobEx = shoulderSafe
          ? pickPreferred(["band_external_rotation", "scapula_squeeze"], "mobility", venue)
          : pickPreferred(["gym_face_pull", "band_external_rotation", "scapula_squeeze"], "strength", venue);
        const recEx = pickPreferred(["scapula_squeeze", "neck_shoulders_release"], "mobility", venue);
        return {
          date,
          weekday,
          focus: "Стабильность и осанка",
          coach_note: "Спокойный контроль лопаток и стабильность плечевого пояса.",
          sessions: [
            sessionFromExercise(mobEx, "ma-thu-stab", dayIdx, "Спокойный контроль лопаток без перегруза."),
            sessionFromExercise(recEx, "ma-thu-rec", dayIdx, "Плечи вниз от ушей, ровный выдох."),
          ],
        };
      }
      if (templateIdx === 4) {
        const shiftEx = pickPreferred(["ma_cossack_shift_controlled", "mobility_ankle_hip"], "mobility", venue);
        const coreEx = pickPreferred(["core_deadbug_controlled", "gym_pallof_press"], "strength", venue);
        const calfEx = pickPreferred(["gym_calf_raise_machine", "heel_raise_support"], "strength", venue);
        return {
          date,
          weekday,
          focus: "Стойки, кор и устойчивость",
          coach_note: "Развиваем опору стоп и стабильность корпуса без лишней усталости.",
          sessions: [
            sessionFromExercise(shiftEx, "ma-fri-shift", dayIdx, "Полная опора стопы и плавный перенос веса."),
            sessionFromExercise(coreEx, "ma-fri-core", dayIdx, "Медленный контроль поясницы и выдоха."),
            sessionFromExercise(calfEx, "ma-fri-calf", dayIdx, "Чёткая пауза внизу и наверху."),
          ],
        };
      }
      if (templateIdx === 5) {
        return {
          date,
          weekday,
          focus: "Прогулка и ритм шагов",
          coach_note: "Разгрузочный сфокусированный шаг на свежем воздухе для восстановления.",
          sessions: buildFocusedWalk(dayIdx, "Разгрузочный шаг и свежий воздух."),
        };
      }
      return restDay(
        date,
        weekday,
        ctx.isLateEvening && dayIdx === 0 ? "Вечерний отдых и восстановление" : "День полного отдыха",
        ctx.isLateEvening && dayIdx === 0
          ? lateEveningRestNote
          : "Полный отдых от зала и татами: сон, вода и восстановление суставов.",
      );
    };
    const maOrder = ctx.isLateEvening ? [6, 0, 1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5, 6];
    const days: WorkoutDayPlan[] = maOrder.map((tmplIdx, i) => {
      const date = addDaysIso(ctx.weekStart, i);
      return buildMaDay(tmplIdx, date, weekdayLabel(date), i);
    });
    return {
      week_start: ctx.weekStart,
      title: "ОФП и мобильность (единоборства)",
      summary: `Формат: ${venueLabel}. Дополнительная программа под регулярные тренировки: подвижность таза и грудного отдела, кор, баланс, работа стоп и полноценный день отдыха. Шаги: ${stepsLabel}. ${rationaleTail}`.trim(),
      days,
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
    const buildFocusedWalk = (dayIndex: number, note = walkPaceNote) => [
      sessionFromExercise(
        walkExForBlocks,
        `walk-${dayIndex}`,
        dayIndex,
        [note, coolNote, pauseNote].filter(Boolean).join(" "),
        focusedWalkMinutes(gentleMedical || pace === "gentle"),
      ),
    ];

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
    let monSpec: GymDaySpec;
    let wedSpec: GymDaySpec;
    let friSpec: GymDaySpec;
    let fourthSpec: GymDaySpec;
    const softCue = [breathSafetyNote, coolNote].filter(Boolean).join(" ");
    const steadyBoost = pace === "steady" ? "Плотная работа в темпе, контролируй технику и прогрессию." : "";

    if (med.flags.protectShoulder) {
      title = "Силовая неделя: ноги, кор и баланс";
      monSpec = {
        focus: "Сила ног и квадрицепсы",
        coach_note: "Фокус на силу ног и уверенную опору без перегруза плечевого пояса.",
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
        coach_note: "Укрепляем кор и мягкую стабильность лопаток без нагрузки на плечо.",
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
        coach_note: "Целевая работа на ягодицы и заднюю поверхность бедра.",
        slots: [
          { candidates: ["gym_hip_thrust", "glute_bridge_gentle", "gym_leg_curl_seated"], durationMin: 12, note: "Сильный выжим через пятки без прогиба поясницы." },
          { candidates: ["gym_leg_curl_seated", "gym_leg_curl_lying"], durationMin: 11, note: "Контролируемое возвращение веса 2 секунды." },
          { candidates: ["gym_leg_curl_lying", "gym_back_extension", "side_lying_clamshell"], durationMin: 10, note: "Таз плотно прижат к опоре." },
          { candidates: ["gym_back_extension", "home_reverse_lunge", "heel_raise_support"], durationMin: 10, note: "Ровная спина, работа от ягодиц." },
          { candidates: ["home_reverse_lunge", "heel_raise_support", "band_side_step"], durationMin: 10, note: "До лёгкого жжения без отказа." },
          { candidates: ["gym_pallof_press", "core_deadbug_controlled"], durationMin: 9, note: "Контроль корпуса на выдохе." },
        ],
      };
      fourthSpec = {
        focus: "Ноги, баланс и кор II",
        coach_note: "Дополнительный силовой объём на нижнюю половину тела и устойчивость.",
        slots: [
          { candidates: ["gym_leg_press", "home_reverse_lunge"], durationMin: 11, note: "Полная стопа на опоре, плавный контроль." },
          { candidates: ["gym_hip_thrust", "glute_bridge_gentle"], durationMin: 11, note: "Пауза 1 с в верхней точке." },
          { candidates: ["gym_leg_curl_seated", "band_side_step"], durationMin: 10, note: "Чёткая негативная фаза без рывков." },
          { candidates: ["balance_single_leg_support", "ma_single_leg_rdl_reach"], durationMin: 10, note: "Стабильный таз и ровное дыхание." },
          { candidates: ["gym_calf_raise_machine", "heel_raise_support"], durationMin: 9, note: "Контроль амплитуды в голеностопе." },
          { candidates: ["gym_pallof_press", "core_deadbug_controlled"], durationMin: 9, note: "Плотный кор на выдохе." },
        ],
      };
    } else if (med.flags.protectJoints) {
      title = "Силовая неделя: ягодицы, верх тела и кор";
      monSpec = {
        focus: "Ягодицы, задняя цепь и кор",
        coach_note: "Работаем над силой ягодиц и стабильностью таза без ударной нагрузки на колени.",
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
        coach_note: "Укрепляем спину и осанку в тренажёрах с комфортным контролем темпа.",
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
        coach_note: "Добавляем тонус рук и контролируемую работу задней поверхности бедра.",
        slots: [
          { candidates: ["gym_leg_curl_lying", "gym_leg_curl_seated"], durationMin: 11, note: "Без переразгибания в нижней точке." },
          { candidates: ["side_lying_clamshell", "band_side_step"], durationMin: 10, note: "Средняя контролируемая амплитуда." },
          { candidates: ["gym_biceps_curl", "gym_hammer_curl"], durationMin: 10, note: "Локти у боков, без раскачки." },
          { candidates: ["gym_triceps_rope_pushdown", "gym_arms_superset"], durationMin: 10, note: "Плечи опущены, ровный выдох." },
          { candidates: ["core_deadbug_controlled", "gym_pallof_press"], durationMin: 10, note: "Контролируемый темп 3-1-2." },
          { candidates: ["gym_rear_delt_fly", "scapula_squeeze"], durationMin: 9, note: "Осанка и стабильность плечевого пояса." },
        ],
      };
      fourthSpec = {
        focus: "Верх тела, ягодицы и кор",
        coach_note: "Четвёртый силовой день: грудь, спина и ягодицы в комфортной амплитуде.",
        slots: [
          { candidates: ["gym_chest_press_machine", "gym_incline_db_press"], durationMin: 11, note: "Плавный жим с опорой спины и ровным выдохом." },
          { candidates: ["gym_seated_row_machine", "gym_lat_pulldown"], durationMin: 11, note: "Тяга локтями назад без прогиба поясницы." },
          { candidates: ["gym_hip_thrust", "glute_bridge_gentle"], durationMin: 10, note: "Работа через пятки в безболевой амплитуде." },
          { candidates: ["gym_pec_deck_fly", "gym_lateral_raise"], durationMin: 9, note: "Плечи опущены от ушей." },
          { candidates: ["gym_arms_superset", "gym_triceps_rope_pushdown"], durationMin: 9, note: "Фиксируй локти у корпуса." },
          { candidates: ["core_deadbug_controlled", "gym_pallof_press"], durationMin: 9, note: "Устойчивый кор без напряжения шеи." },
        ],
      };
    } else if (gentleMedical) {
      title = "Силовая неделя в зале (контроль дыхания и темпа)";
      const safeTail = [breathSafetyNote || "Ровный выдох на усилии, без задержки дыхания.", "Пауза отдыха 90 с.", coolNote].filter(Boolean).join(" ");
      monSpec = {
        focus: "Грудь, плечи и трицепс (тренажёры)",
        coach_note: "Жимовой день на тренажёрах с ровным выдохом и паузами отдыха 90 с.",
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
        coach_note: "Тяговой день на блоках и тренажёрах с контролем осанки и дыхания.",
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
        coach_note: "Сила ног на изолированных тренажёрах без осевой нагрузки и задержки дыхания.",
        slots: [
          { candidates: ["gym_leg_extension_machine", "seated_leg_ext_iso"], durationMin: 11, note: safeTail },
          { candidates: ["gym_leg_curl_seated", "gym_leg_curl_lying"], durationMin: 11, note: safeTail },
          { candidates: ["gym_leg_curl_lying", "gym_back_extension"], durationMin: 10, note: safeTail },
          { candidates: ["gym_calf_raise_machine", "heel_raise_support"], durationMin: 9, note: safeTail },
          { candidates: ["gym_pallof_press", "core_deadbug_controlled"], durationMin: 10, note: safeTail },
          { candidates: ["band_side_step", "gym_back_extension"], durationMin: 9, note: safeTail },
        ],
      };
      fourthSpec = {
        focus: "Верх тела и кор (тренажёры)",
        coach_note: "Четвёртый день на тренажёрах с прохладным темпом и длинным отдыхом.",
        slots: [
          { candidates: ["gym_incline_db_press", "gym_chest_press_machine"], durationMin: 10, note: safeTail },
          { candidates: ["gym_seated_row_machine", "gym_lat_pulldown"], durationMin: 10, note: safeTail },
          { candidates: ["gym_pec_deck_fly", "gym_lateral_raise"], durationMin: 9, note: safeTail },
          { candidates: ["gym_face_pull", "scapula_squeeze"], durationMin: 9, note: safeTail },
          { candidates: ["gym_arms_superset", "gym_triceps_rope_pushdown"], durationMin: 9, note: safeTail },
          { candidates: ["gym_pallof_press", "core_deadbug_controlled"], durationMin: 9, note: safeTail },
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
        fourthSpec = chestDaySpec;
      } else if (trainingFocus === "chest_arms") {
        monSpec = chestDaySpec;
        wedSpec = legsDaySpec;
        friSpec = armsExtraSpec;
        fourthSpec = { ...backDaySpec, focus: "Спина, дельты и баланс" };
      } else if (trainingFocus === "back_posture") {
        monSpec = postureSpec;
        wedSpec = legsDaySpec;
        friSpec = { ...backDaySpec, focus: "Тяги, осанка и руки" };
        fourthSpec = chestDaySpec;
      } else if (trainingFocus === "core_fatloss") {
        monSpec = coreFatlossSpec;
        wedSpec = { ...legsDaySpec, focus: "Ноги, ягодицы и пресс" };
        friSpec = { ...backDaySpec, focus: "Спина, дельты и кор" };
        fourthSpec = glutesSpec;
      } else {
        monSpec = chestDaySpec;
        wedSpec = backDaySpec;
        friSpec = legsDaySpec;
        fourthSpec = armsExtraSpec;
      }
    }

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

    const buildActiveMobilityDay = (dayIndex: number, date: string, weekday: string, allowIntervals: boolean): WorkoutDayPlan => {
      const mobEx = allowIntervals
        ? pickPreferred(["thoracic_open_wall", "mobility_ankle_hip", "scapula_squeeze"], "mobility", gymVenue)
        : pickPreferred(["mobility_ankle_hip", "thoracic_open_wall", "neck_shoulders_release"], "mobility", gymVenue);
      const cardioSessions = allowIntervals
        ? [sessionFromExercise(pickPreferred(["cardio_brisk_intervals", "walk_treadmill_25"], "cardio", gymVenue), `gym-cardio-${dayIndex}`, dayIndex, "Бодрый темп, держи пульс в рабочей зоне.")]
        : buildFocusedWalk(dayIndex, walkPaceNote);
      return {
        date,
        weekday,
        focus: allowIntervals ? "Кардио и подвижность" : "Дорожка и подвижность",
        coach_note: allowIntervals
          ? "Аэробная работа в комфортной пульсовой зоне и раскрытие грудного отдела."
          : "Сфокусированная прогулка или дорожка и мобильность суставов между силовыми.",
        sessions: [
          ...cardioSessions,
          sessionFromExercise(mobEx, `gym-mob-${dayIndex}`, dayIndex, ["Плавная амплитуда без боли.", pauseNote].filter(Boolean).join(" ")),
        ],
      };
    };

    const canIntervals = pace === "steady" && !med.flags.noOverheating && !med.flags.protectJoints && !med.flags.noValsalva;
    const summary =
      pace === "steady"
        ? `Формат: ${venueLabel}, режим «${paceTag}». 4 силовых дня по ${slotCount} упражнений, 1 кардио-день и 2 полных дня отдыха. Шаги: ${stepsLabel}. ${rationaleTail}`.trim()
        : pace === "gentle"
          ? `Формат: ${venueLabel}, режим «${paceTag}». Короткие силовые тренировки по ${slotCount} упражнения, сфокусированные шаги и 2-3 полных дня отдыха. Шаги: ${stepsLabel}. ${rationaleTail}`.trim()
          : `Формат: ${venueLabel}, режим «${paceTag}». 3 силовых дня через день по ${slotCount} упражнений, 2 дня шагов/подвижности и 2 полных дня отдыха. Шаги: ${stepsLabel}. ${rationaleTail}`.trim();

    const days: WorkoutDayPlan[] = [];
    for (let i = 0; i < 7; i++) {
      const date = addDaysIso(ctx.weekStart, i);
      const weekday = weekdayLabel(date);
      if (pace === "steady") {
        // 4 strength days, 1 active cardio/mobility day, 2 full rest days
        if (ctx.isLateEvening) {
          if (i === 0) days.push(restDay(date, weekday, "Вечерний отдых и восстановление", lateEveningRestNote));
          else if (i === 1) days.push(buildGymDay(i, date, weekday, monSpec));
          else if (i === 2) days.push(buildGymDay(i, date, weekday, wedSpec));
          else if (i === 3) days.push(buildActiveMobilityDay(i, date, weekday, canIntervals));
          else if (i === 4) days.push(restDay(date, weekday, "День полного отдыха", "Плановый день отдыха между силовыми: сон, вода и белок."));
          else if (i === 5) days.push(buildGymDay(i, date, weekday, friSpec));
          else days.push(buildGymDay(i, date, weekday, fourthSpec));
        } else {
          if (i === 0) days.push(buildGymDay(i, date, weekday, monSpec));
          else if (i === 1) days.push(buildActiveMobilityDay(i, date, weekday, canIntervals));
          else if (i === 2) days.push(buildGymDay(i, date, weekday, wedSpec));
          else if (i === 3) days.push(restDay(date, weekday, "День полного отдыха", "Плановый день отдыха между силовыми: сон, вода и белок."));
          else if (i === 4) days.push(buildGymDay(i, date, weekday, friSpec));
          else if (i === 5) days.push(buildGymDay(i, date, weekday, fourthSpec));
          else days.push(restDay(date, weekday, "День полного отдыха", "Полное восстановление перед новым циклом: сон 7,5–8 часов и вода."));
        }
      } else if (pace === "gentle") {
        // 3 short strength days, 1-2 active walk days, 2-3 full rest days
        if (ctx.isLateEvening) {
          if (i === 0) days.push(restDay(date, weekday, "Вечерний отдых и восстановление", lateEveningRestNote));
          else if (i === 1) days.push(buildGymDay(i, date, weekday, monSpec));
          else if (i === 2) days.push(buildActiveMobilityDay(i, date, weekday, false));
          else if (i === 3) days.push(buildGymDay(i, date, weekday, wedSpec));
          else if (i === 4) days.push(restDay(date, weekday));
          else if (i === 5) days.push(buildGymDay(i, date, weekday, friSpec));
          else days.push(restDay(date, weekday));
        } else {
          if (i === 0) days.push(buildGymDay(i, date, weekday, monSpec));
          else if (i === 1) days.push(buildActiveMobilityDay(i, date, weekday, false));
          else if (i === 2) days.push(buildGymDay(i, date, weekday, wedSpec));
          else if (i === 3) days.push(restDay(date, weekday));
          else if (i === 4) days.push(buildGymDay(i, date, weekday, friSpec));
          else if (i === 5) days.push(gentleMedical ? restDay(date, weekday) : buildActiveMobilityDay(i, date, weekday, false));
          else days.push(restDay(date, weekday));
        }
      } else {
        // moderate: 3 strength days через день + 2 active/steps days + 2 full rest days
        if (ctx.isLateEvening) {
          if (i === 0) days.push(restDay(date, weekday, "Вечерний отдых и восстановление", lateEveningRestNote));
          else if (i === 1) days.push(buildGymDay(i, date, weekday, monSpec));
          else if (i === 2) days.push(buildActiveMobilityDay(i, date, weekday, false));
          else if (i === 3) days.push(buildGymDay(i, date, weekday, wedSpec));
          else if (i === 4) days.push(buildActiveMobilityDay(i, date, weekday, false));
          else if (i === 5) days.push(buildGymDay(i, date, weekday, friSpec));
          else days.push(restDay(date, weekday));
        } else {
          if (i === 0) days.push(buildGymDay(i, date, weekday, monSpec));
          else if (i === 1) days.push(buildActiveMobilityDay(i, date, weekday, false));
          else if (i === 2) days.push(buildGymDay(i, date, weekday, wedSpec));
          else if (i === 3) days.push(buildActiveMobilityDay(i, date, weekday, false));
          else if (i === 4) days.push(buildGymDay(i, date, weekday, friSpec));
          else days.push(restDay(date, weekday));
        }
      }
    }

    return { week_start: ctx.weekStart, title, summary, days };
  }

  if (athleticMode) {
    const walkExForBlocks = pick("walk", venue);
    const pace =
      ctx.profile.preferred_pace === "steady" || ctx.profile.preferred_pace === "gentle"
        ? ctx.profile.preferred_pace
        : "moderate";
    const buildFocusedWalk = (dayIndex: number, note = "Спокойный темп, ровное дыхание.") => [
      sessionFromExercise(walkExForBlocks, `walk-${dayIndex}`, dayIndex, note, focusedWalkMinutes(pace === "gentle")),
    ];
    const isHomeOnly = venue === "home" || eq !== "gym";
    const strengthVenue: TrainingVenue = venue === "home" ? "home" : venue;

    if (med.flags.protectShoulder) {
      const shoulderNote = "Уверенный рабочий темп, контроль техники и ровное дыхание.";
      const buildShoulderDay = (tmplIdx: number, date: string, weekday: string, dayIdx: number): WorkoutDayPlan => {
        if (tmplIdx === 0) {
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
          return {
            date,
            weekday,
            focus: "Сила ног",
            coach_note: "Уверенный темп для ног с контролем колена и плавной негативной фазой.",
            sessions: [
              sessionFromExercise(ex1, `ath-leg-1-${dayIdx}`, dayIdx, shoulderNote),
              sessionFromExercise(ex2, `ath-leg-2-${dayIdx}`, dayIdx, "Ровный выдох на усилии, отдых 75-90 с."),
              sessionFromExercise(ex3, `ath-leg-3-${dayIdx}`, dayIdx, "Контроль колена и плавная негативная фаза."),
            ],
          };
        }
        if (tmplIdx === 1) {
          const mobEx = pickPreferred(["mobility_ankle_hip"], "mobility", venue);
          return {
            date,
            weekday,
            focus: "Шаги и подвижность",
            coach_note: "Сфокусированный шаг и мобильность суставов между силовыми днями.",
            sessions: [
              ...buildFocusedWalk(dayIdx, "Разгоняем восстановление ног спокойным шагом."),
              sessionFromExercise(mobEx, `mob-${dayIdx}`, dayIdx, "Без резких рывков."),
            ],
          };
        }
        if (tmplIdx === 2) {
          const coreEx = pickPreferred(["gym_pallof_press", "core_deadbug_controlled"], "strength", venue);
          const rotEx = pickPreferred(["band_external_rotation"], "strength", venue);
          const scapEx = pickPreferred(["scapula_squeeze"], "mobility", venue);
          return {
            date,
            weekday,
            focus: "Кор и стабилизация лопатки",
            coach_note: "Плотный контроль корпуса и мягкая работа лопаток без перегруза.",
            sessions: [
              sessionFromExercise(coreEx, `core-${dayIdx}`, dayIdx, "Плотный контроль корпуса без натуживания."),
              sessionFromExercise(rotEx, `rot-${dayIdx}`, dayIdx, "Лёгкая лента и только комфортная амплитуда."),
              sessionFromExercise(scapEx, `scap-${dayIdx}`, dayIdx, "Плечи вниз от ушей, мягкий контроль."),
            ],
          };
        }
        if (tmplIdx === 3) {
          const mobEx = pickPreferred(["thoracic_open_wall"], "mobility", venue);
          const cardioSessions = isHomeOnly
            ? buildFocusedWalk(dayIdx, "Лёгкая домашняя ходьба для ритма дня.")
            : [sessionFromExercise(pickPreferred(["cardio_brisk_intervals"], "cardio", venue), `cardio-${dayIdx}`, dayIdx, "Управляемый темп, плечи расслаблены.")];
          return {
            date,
            weekday,
            focus: "Кардио и грудной отдел",
            coach_note: "Поддерживаем выносливость и раскрываем грудной отдел.",
            sessions: [...cardioSessions, sessionFromExercise(mobEx, `mob-th-${dayIdx}`, dayIdx, "Средняя комфортная амплитуда.")],
          };
        }
        if (tmplIdx === 4) {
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
          return {
            date,
            weekday,
            focus: "Ноги и устойчивость",
            coach_note: "Укрепляем ягодицы, голеностоп и устойчивый кор.",
            sessions: [
              sessionFromExercise(ex1, `ath-low-1-${dayIdx}`, dayIdx, shoulderNote),
              sessionFromExercise(ex2, `ath-low-2-${dayIdx}`, dayIdx, "Уверенный темп, ровный корпус."),
              sessionFromExercise(ex3, `ath-low-3-${dayIdx}`, dayIdx, "До лёгкого жжения без отказа."),
            ],
          };
        }
        return restDay(
          date,
          weekday,
          ctx.isLateEvening && dayIdx === 0 ? "Вечерний отдых и восстановление" : "День полного отдыха",
          ctx.isLateEvening && dayIdx === 0 ? lateEveningRestNote : undefined,
        );
      };
      const order =
        pace === "steady"
          ? ctx.isLateEvening
            ? [6, 0, 2, 3, 6, 4, 0]
            : [0, 3, 2, 6, 4, 0, 6]
          : ctx.isLateEvening
            ? [6, 0, 1, 2, 3, 4, 6]
            : [0, 1, 2, 3, 4, 6, 6];
      const days: WorkoutDayPlan[] = order.map((tmplIdx, i) => {
        const date = addDaysIso(ctx.weekStart, i);
        return buildShoulderDay(tmplIdx, date, weekdayLabel(date), i);
      });
      return {
        week_start: ctx.weekStart,
        title: "Силовая неделя: ноги, кор и баланс",
        summary: `Формат: ${venueLabel}. Акцент на силу ног, кор, выносливость, стабильность верха спины и полноценные дни отдыха. Шаги: ${stepsLabel}. ${rationaleTail}`.trim(),
        days,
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

    const buildStrengthDay = (variant: 0 | 1 | 2 | 3, date: string, weekday: string, dayIdx: number): WorkoutDayPlan => {
      const targetCount = pace === "steady" ? 4 : 3;
      const pool =
        variant === 0
          ? trainingFocus === "glutes_legs"
            ? athLowerPool
            : athUpperPool
          : variant === 1
            ? trainingFocus === "glutes_legs"
              ? athUpperPool
              : athLowerPool
            : variant === 2
              ? athFullPool
              : trainingFocus === "glutes_legs"
                ? athLowerPool
                : athUpperPool;
      const focus =
        variant === 0
          ? trainingFocus === "glutes_legs"
            ? "Ягодицы и ноги дома"
            : trainingFocus === "back_posture"
              ? "Спина и осанка"
              : "Сила верха тела"
          : variant === 1
            ? trainingFocus === "glutes_legs"
              ? "Верх тела и осанка"
              : trainingFocus === "core_fatloss"
                ? "Кор, ноги и темп"
                : "Сила ног и кор"
            : variant === 2
              ? trainingFocus === "chest_arms"
                ? "Руки, грудь и тонус"
                : "Всё тело и прогрессия"
              : "Акцент на фокус и прогрессию";
      const coachNote =
        variant === 0
          ? "Задаём рабочий ритм в начале недели с полным контролем техники."
          : variant === 1
            ? "Балансируем неделю работой на кор и опорную силу ног."
            : variant === 2
              ? "Закрепляем целевой фокус недели умеренным рабочим объёмом."
              : "Четвёртая силовая сессия недели для уверенного прогресса.";
      const sessions: WorkoutSession[] = [];
      for (let s = 0; s < targetCount; s++) {
        const ex = pickPreferred([...pool, ...athFullPool], "strength", strengthVenue);
        sessions.push(sessionFromExercise(ex, `ath-d${dayIdx}-${s + 1}`, dayIdx, "Запас 1-2 повтора, контролируй технику и выдох."));
      }
      return { date, weekday, focus, coach_note: coachNote, sessions };
    };

    const buildWalkMobilityDay = (date: string, weekday: string, dayIdx: number, cardioFirst = false): WorkoutDayPlan => {
      const mobEx = pickPreferred([cardioFirst ? "thoracic_open_wall" : "mobility_ankle_hip"], "mobility", strengthVenue);
      const cardioSessions =
        cardioFirst && !isHomeOnly
          ? [sessionFromExercise(pickPreferred(["cardio_brisk_intervals"], "cardio", strengthVenue), `cardio-${dayIdx}`, dayIdx, "Управляемые интервалы бодрой ходьбы.")]
          : buildFocusedWalk(dayIdx, "Сфокусированное активное восстановление между силовыми.");
      return {
        date,
        weekday,
        focus: cardioFirst ? "Кардио и подвижность" : "Шаги и подвижность",
        coach_note: cardioFirst
          ? "Поддерживаем аэробный расход энергии и раскрываем грудной отдел."
          : "Восстановительный шаг и мягкая мобильность для кровотока и лёгкости.",
        sessions: [...cardioSessions, sessionFromExercise(mobEx, `mob-${dayIdx}`, dayIdx, "Спокойная контролируемая амплитуда.")],
      };
    };

    const days: WorkoutDayPlan[] = [];
    for (let i = 0; i < 7; i++) {
      const date = addDaysIso(ctx.weekStart, i);
      const weekday = weekdayLabel(date);
      if (pace === "steady") {
        if (ctx.isLateEvening) {
          if (i === 0) days.push(restDay(date, weekday, "Вечерний отдых и восстановление", lateEveningRestNote));
          else if (i === 1) days.push(buildStrengthDay(0, date, weekday, i));
          else if (i === 2) days.push(buildStrengthDay(1, date, weekday, i));
          else if (i === 3) days.push(buildWalkMobilityDay(date, weekday, i, true));
          else if (i === 4) days.push(restDay(date, weekday));
          else if (i === 5) days.push(buildStrengthDay(2, date, weekday, i));
          else days.push(buildStrengthDay(3, date, weekday, i));
        } else {
          if (i === 0) days.push(buildStrengthDay(0, date, weekday, i));
          else if (i === 1) days.push(buildWalkMobilityDay(date, weekday, i, true));
          else if (i === 2) days.push(buildStrengthDay(1, date, weekday, i));
          else if (i === 3) days.push(restDay(date, weekday));
          else if (i === 4) days.push(buildStrengthDay(2, date, weekday, i));
          else if (i === 5) days.push(buildStrengthDay(3, date, weekday, i));
          else days.push(restDay(date, weekday));
        }
      } else if (pace === "gentle") {
        if (ctx.isLateEvening) {
          if (i === 0) days.push(restDay(date, weekday, "Вечерний отдых и восстановление", lateEveningRestNote));
          else if (i === 1) days.push(buildStrengthDay(0, date, weekday, i));
          else if (i === 2) days.push(buildWalkMobilityDay(date, weekday, i, false));
          else if (i === 3) days.push(buildStrengthDay(1, date, weekday, i));
          else if (i === 4) days.push(restDay(date, weekday));
          else if (i === 5) days.push(buildWalkMobilityDay(date, weekday, i, false));
          else days.push(restDay(date, weekday));
        } else {
          if (i === 0) days.push(buildStrengthDay(0, date, weekday, i));
          else if (i === 1) days.push(buildWalkMobilityDay(date, weekday, i, false));
          else if (i === 2) days.push(buildStrengthDay(1, date, weekday, i));
          else if (i === 3) days.push(restDay(date, weekday));
          else if (i === 4) days.push(buildWalkMobilityDay(date, weekday, i, false));
          else if (i === 5) days.push(buildStrengthDay(2, date, weekday, i));
          else days.push(restDay(date, weekday));
        }
      } else {
        if (ctx.isLateEvening) {
          if (i === 0) days.push(restDay(date, weekday, "Вечерний отдых и восстановление", lateEveningRestNote));
          else if (i === 1) days.push(buildStrengthDay(0, date, weekday, i));
          else if (i === 2) days.push(buildWalkMobilityDay(date, weekday, i, false));
          else if (i === 3) days.push(buildStrengthDay(1, date, weekday, i));
          else if (i === 4) days.push(buildWalkMobilityDay(date, weekday, i, true));
          else if (i === 5) days.push(buildStrengthDay(2, date, weekday, i));
          else days.push(restDay(date, weekday));
        } else {
          if (i === 0) days.push(buildStrengthDay(0, date, weekday, i));
          else if (i === 1) days.push(buildWalkMobilityDay(date, weekday, i, false));
          else if (i === 2) days.push(buildStrengthDay(1, date, weekday, i));
          else if (i === 3) days.push(buildWalkMobilityDay(date, weekday, i, true));
          else if (i === 4) days.push(buildStrengthDay(2, date, weekday, i));
          else days.push(restDay(date, weekday));
        }
      }
    }
    const paceLabelRu = pace === "steady" ? "4 силовых дня, 1 кардио и 2 дня отдыха" : pace === "gentle" ? "короткие силовые, прогулки и 2 дня отдыха" : "3 силовых дня через день, шаги и 2 дня отдыха";
    return {
      week_start: ctx.weekStart,
      title: "Силовая неделя и прогрессия",
      summary: `Формат: ${venueLabel}. ${paceLabelRu}, шаги ${stepsLabel}. ${rationaleTail}`.trim(),
      days,
    };
  }

  const days: WorkoutDayPlan[] = [];
  for (let i = 0; i < 7; i++) {
    const date = addDaysIso(ctx.weekStart, i);
    const weekday = weekdayLabel(date);
    const focus = DAY_FOCUS_POOL[i % DAY_FOCUS_POOL.length];

    if (walkingOnly) {
      const isWalkRest = ctx.isLateEvening ? i === 0 || i === 4 : i === 3 || i === 6;
      if (isWalkRest) {
        days.push(
          restDay(
            date,
            weekday,
            ctx.isLateEvening && i === 0 ? "Вечерний отдых и восстановление" : "День полного отдыха",
            ctx.isLateEvening && i === 0 ? lateEveningRestNote : "День без обязательных прогулок: спокойный отдых, сон и вода.",
          ),
        );
        continue;
      }
      const walkEx = pick("walk", venue);
      if (walkEx.kind === "walk") {
        const blocks = splitWalkBlocks(ctx.stepsGoalMin, { gentle: gentleMedical, flare: recoveryMode, hasOtherWorkout: false });
        const sessions = buildDayWalkSessions(walkEx, i, blocks, `${coolNote} ${pauseNote}`.trim());
        days.push({ date, weekday, focus, sessions });
      } else {
        days.push({ date, weekday, focus, sessions: [sessionFromExercise(walkEx, "recover-walk", i, `${coolNote} ${pauseNote}`.trim())] });
      }
      continue;
    }

    if (recoveryMode) {
      const isFlareRest = ctx.isLateEvening ? i === 0 || i === 3 || i === 6 : i === 2 || i === 4 || i === 6;
      if (isFlareRest) {
        days.push(
          restDay(
            date,
            weekday,
            ctx.isLateEvening && i === 0 ? "Вечерний отдых и восстановление" : "День полного отдыха",
            ctx.isLateEvening && i === 0
              ? lateEveningRestNote
              : "Бережный день полного отдыха: сон, тепло/прохлада по самочувствию и вода без нагрузки.",
          ),
        );
        continue;
      }
      const walkEx = pick("walk", venue);
      const mobEx = pick("mobility", venue);
      const gentleWalkMin = 20;
      days.push({
        date,
        weekday,
        focus: i % 2 === 0 ? "Мягкая прогулка" : "Подвижность и бережный шаг",
        coach_note: "Щадящая активность 15-25 мин без спешки и перегруза.",
        sessions:
          i === 1 || i === 5
            ? [
                sessionFromExercise(walkEx, `flare-walk-${i}`, i, `${coolNote} ${pauseNote}`.trim(), gentleWalkMin),
                sessionFromExercise(mobEx, `flare-mob-${i}`, i, `${pauseNote} ${coolNote}`.trim(), 10),
              ]
            : [sessionFromExercise(walkEx, `flare-walk-${i}`, i, `${coolNote} ${pauseNote}`.trim(), gentleWalkMin)],
      });
      continue;
    }

    const isGentleRest = ctx.isLateEvening ? i === 0 || i === 4 : i === 3 || i === 6;
    if (isGentleRest) {
      days.push(
        restDay(
          date,
          weekday,
          ctx.isLateEvening && i === 0 ? "Вечерний отдых и восстановление" : "День полного отдыха",
          ctx.isLateEvening && i === 0 ? lateEveningRestNote : undefined,
        ),
      );
      continue;
    }

    const isStrengthDay = ctx.isLateEvening ? i === 1 || i === 5 : i === 1 || i === 4;
    if (isStrengthDay) {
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

    const walkEx = pick("walk", venue);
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
    ? `Формат: ${venueLabel}. План на прогулки блоками по 15-30 мин и полноценные дни отдыха, без силовых и зала. Ориентир дня с бытовыми шагами: ${stepsLabel}. ${rationaleTail}`.trim()
    : recoveryMode
      ? `Формат: ${venueLabel}. Щадящий режим: короткие прогулки 15-25 мин и 3 дня полного отдыха. Ориентир шагов: ${stepsLabel}. ${rationaleTail}`.trim()
      : `Формат: ${venueLabel}. Дневная цель с бытовыми шагами: ${stepsLabel}. Мягкая нагрузка и 2 дня полного отдыха. ${rationaleTail}`.trim();

  return {
    week_start: ctx.weekStart,
    title,
    summary,
    days: days.map((d) => ({
      ...d,
      coach_note:
        d.coach_note ||
        (d.is_rest
          ? "Полный отдых от тренировок: фокус на сон, воду и восстановление."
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
    if (day.is_rest) {
      return {
        ...day,
        is_rest: true,
        weekday: sanitizeRussianText(day.weekday || weekdayLabel(day.date)),
        focus: sanitizeRussianText(day.focus || "День полного отдыха"),
        coach_note: day.coach_note ? sanitizeRussianText(day.coach_note) : null,
        sessions: [],
      };
    }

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
    const focusRaw = typeof row.focus === "string" ? row.focus.trim() : "";
    const isRest =
      row.is_rest === true ||
      (row.is_rest !== false && sessionsRaw.length === 0 && /отдых|выходн/i.test(focusRaw));
    if (isRest) {
      return {
        date,
        weekday: sanitizeRussianText(String(row.weekday || weekdayLabel(date))),
        focus: sanitizeRussianText(focusRaw || "День полного отдыха"),
        coach_note:
          typeof row.coach_note === "string" && row.coach_note.trim()
            ? sanitizeRussianText(row.coach_note.trim())
            : "Полный отдых от тренировок: фокус на сон, воду и восстановление.",
        is_rest: true,
        sessions: [],
      };
    }
    const sessions: WorkoutSession[] = sessionsRaw.map((s, sIndex) => {
      const item = (s ?? {}) as Record<string, unknown>;
      const compactId = typeof item.id === "string" ? item.id.trim() : "";
      const legacyExId = typeof item.exercise_id === "string" ? item.exercise_id.trim() : "";
      const matchedEx = findExerciseById(legacyExId) || findExerciseById(compactId);
      const rawKey = typeof item.key === "string" && item.key.trim() ? item.key.trim() : `s${sIndex + 1}`;
      const durationMin = Math.max(
        5,
        Math.round(Number(item.min ?? item.duration_min) || matchedEx?.defaultDurationMin || 25),
      );
      const whyRaw =
        typeof item.why === "string"
          ? item.why.trim()
          : typeof item.notes === "string"
            ? item.notes.trim()
            : "";

      if (matchedEx) {
        const baseParams = `${matchedEx.params.sets}, ${matchedEx.params.reps}.`;
        const notes = sanitizeRussianText(whyRaw ? `${baseParams} ${whyRaw}` : baseParams).slice(0, 240);
        return {
          id: `d${index}-${rawKey}`,
          key: rawKey,
          exercise_id: matchedEx.id,
          title: sanitizeRussianText(matchedEx.title),
          kind: matchedEx.kind,
          duration_min: durationMin,
          notes,
          steps_hint: matchedEx.kind === "walk" ? walkStepsRange(durationMin).label : null,
          venue: matchedEx.venues[0] ?? null,
          breathing_plan: matchedEx.breathingPlan ?? null,
        };
      }

      const kind = String(item.kind || "walk") as WorkoutKind;
      const safeKind: WorkoutKind = ["walk", "strength", "mobility", "recovery", "cardio"].includes(kind) ? kind : "walk";
      return {
        id: `d${index}-${rawKey}`,
        key: rawKey,
        exercise_id: legacyExId || compactId || null,
        title: sanitizeRussianText(String(item.title || "Прогулка")),
        kind: safeKind,
        duration_min: durationMin,
        notes: sanitizeRussianText(whyRaw),
        steps_hint: safeKind === "walk" ? walkStepsRange(durationMin).label : null,
      };
    });
    return {
      date,
      weekday: sanitizeRussianText(String(row.weekday || weekdayLabel(date))),
      focus: sanitizeRussianText(focusRaw || DAY_FOCUS_POOL[index % DAY_FOCUS_POOL.length]),
      coach_note: typeof row.coach_note === "string" && row.coach_note.trim() ? sanitizeRussianText(row.coach_note.trim()) : null,
      is_rest: false,
      sessions: sessions.length ? sessions : [sessionFromExercise(findExerciseById("walk_calm_30")!, `walk-${index}`, index)],
    };
  });
  while (days.length < 7) {
    const idx = days.length;
    const date = addDaysIso(weekStart, idx);
    if (idx === 6) {
      days.push({
        date,
        weekday: weekdayLabel(date),
        focus: "День полного отдыха",
        coach_note: "Полный отдых от тренировок: фокус на сон, воду и восстановление.",
        is_rest: true,
        sessions: [],
      });
    } else {
      days.push({
        date,
        weekday: weekdayLabel(date),
        focus: DAY_FOCUS_POOL[idx % DAY_FOCUS_POOL.length],
        is_rest: false,
        sessions: [sessionFromExercise(findExerciseById("walk_calm_30")!, `walk-${idx}`, idx)],
      });
    }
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
