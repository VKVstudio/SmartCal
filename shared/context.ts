import type {
  DevicePreset,
  GoalMode,
  HealthCheckin,
  HealthProfile,
  HealthState,
  Sex,
  TrainingFocus,
  TrainingVenue,
} from "./types";
import { formatMedicalGuidanceForPrompt, type MedicalGuidance } from "./medical-rules";
import { energyDensity, proteinDensity } from "./nutrition";

/**
 * Per-block context builders ensuring every LLM call receives only the minimal,
 * pre-computed slice belonging strictly to a single user_id.
 */

export interface DayCoachContextInput {
  timeNow: string;
  goalMode: GoalMode;
  goalDetail?: string;
  healthState: HealthState;
  kcalTarget: number;
  proteinTarget: number;
  fatTarget: number;
  carbsTarget: number;
  eatenKcal: number;
  eatenProtein: number;
  eatenFat: number;
  eatenCarbs: number;
  carbsToday?: number;
  fatToday?: number;
  remainingKcal: number;
  remainingProtein: number;
  remainingFat: number;
  remainingCarbs: number;
  eatenGrams?: number;
  eatenFiberG?: number;
  fastCarbsMeals?: number;
  avgKcal7d?: number | null;
  avgProtein7d?: number | null;
  avgCarbs7d?: number | null;
  avgFat7d?: number | null;
  eatenList: string;
  steps: number | null;
  stepsGoalMin: number;
  stepsGoalMax: number;
  waterMl: number;
  waterGoalMl: number;
  holidayMode: boolean;
  maintenanceKcal: number;
  allergies: string;
  dislikedFoods: string;
  favoriteFoods: string;
  cuisines: string;
  medicalFlags: string;
  cycleNote: string;
  checkin: string;
  workoutToday: string;
  venue?: TrainingVenue | string;
  equipment?: string;
  fitnessLevel?: string;
  preferredPace?: string;
  trainingFocus?: TrainingFocus | string;
  weatherSummary?: string;
  recoveryMetrics?: string;
  topUpHints?: string[];
  constraintsNotes?: string;
  question?: string;
}

const GOAL_LABEL: Record<GoalMode, string> = {
  lose: "похудение (дефицит, фокус на сытость и белок)",
  maintain: "поддержание / рекомпозиция (фокус на 7-дневное среднее и белок)",
  gain: "набор массы (умеренный профицит, комфортная энергоплотность без перегрузки ЖКТ)",
  health: "здоровье и энергия (без давления по дефициту, фокус на регулярность и ровную энергию)",
};

export function buildDayCoachPrompt(input: DayCoachContextInput): string {
  const eatenDensity =
    input.eatenGrams && input.eatenGrams > 0 ? energyDensity(input.eatenKcal, input.eatenGrams) : null;
  const eatenProteinDens = input.eatenKcal > 0 ? proteinDensity(input.eatenProtein, input.eatenKcal) : null;

  const lines = [
    `Время: ${input.timeNow}`,
    `Цель: ${GOAL_LABEL[input.goalMode] || GOAL_LABEL.maintain}.`,
    ...(input.goalDetail ? [`Конкретная цель пользователя: ${input.goalDetail}.`] : []),
    `Состояние здоровья сейчас: ${input.healthState === "flare" ? "обострение (максимально бережно)" : "спокойно"}.`,
    `Норма дня: ${Math.round(input.kcalTarget)} ккал, белок ${Math.round(input.proteinTarget)} г, жиры ${Math.round(input.fatTarget)} г, углеводы ${Math.round(input.carbsTarget)} г.`,
    `Уже съедено сегодня: ${Math.round(input.eatenKcal)} ккал, Б ${Math.round(input.eatenProtein)} г, Ж ${Math.round(input.fatToday ?? input.eatenFat)} г, У ${Math.round(input.carbsToday ?? input.eatenCarbs)} г.`,
    `Осталось до нормы: ${Math.round(input.remainingKcal)} ккал, белок ${Math.round(input.remainingProtein)} г, жиры ${Math.round(input.remainingFat)} г, углеводы ${Math.round(input.remainingCarbs)} г.`,
  ];

  if (eatenDensity != null && eatenDensity > 0) {
    lines.push(`Энергоплотность рациона сегодня: ${eatenDensity} ккал/100 г.`);
  }
  if (eatenProteinDens != null && eatenProteinDens > 0) {
    lines.push(`Белковая плотность сегодня: ${eatenProteinDens} г белка/100 ккал.`);
  }
  if (input.eatenFiberG != null && input.eatenFiberG > 0) {
    lines.push(`Клетчатка за день (ориентировочно): ${Math.round(input.eatenFiberG)} г.`);
  }
  if (input.fastCarbsMeals != null && input.fastCarbsMeals > 0) {
    lines.push(`Приёмы с быстрыми углеводами соло (риск скачка голода): ${input.fastCarbsMeals}.`);
  }
  if (input.avgKcal7d != null && input.avgProtein7d != null) {
    const avgExtra: string[] = [];
    if (input.avgFat7d != null) avgExtra.push(`жиры ${Math.round(input.avgFat7d)} г`);
    if (input.avgCarbs7d != null) avgExtra.push(`углеводы ${Math.round(input.avgCarbs7d)} г`);
    lines.push(
      `Среднее за 7 дней: ${Math.round(input.avgKcal7d)} ккал и ${Math.round(input.avgProtein7d)} г белка${avgExtra.length ? `, ${avgExtra.join(", ")}` : ""}.`,
    );
  }

  lines.push(`Фактически съеденные блюда сегодня: ${input.eatenList || "пока ничего не записано"}.`);
  lines.push(`Шаги сегодня: ${input.steps ?? "не указаны"} (цель ${input.stepsGoalMin}-${input.stepsGoalMax}).`);
  lines.push(`Вода сегодня: ${input.waterMl} / ${input.waterGoalMl} мл.`);
  lines.push(`Режим дня: ${input.holidayMode ? `поддержка / праздники (${Math.round(input.maintenanceKcal)} ккал)` : "обычный"}.`);
  lines.push(`Самочувствие: ${input.checkin}.`);
  if (input.recoveryMetrics) lines.push(`Сон и нагрузка по трекеру: ${input.recoveryMetrics}.`);
  if (input.weatherSummary) lines.push(`Погода: ${input.weatherSummary}.`);
  lines.push(`Движение на сегодня: ${input.workoutToday}.`);
  const trainingParts: string[] = [];
  if (input.venue) trainingParts.push(`площадка ${input.venue}`);
  if (input.equipment) trainingParts.push(`инвентарь ${EQUIPMENT_PROMPT_LABEL[input.equipment] || input.equipment}`);
  if (input.fitnessLevel) trainingParts.push(`уровень ${FITNESS_PROMPT_LABEL[input.fitnessLevel] || input.fitnessLevel}`);
  if (input.preferredPace) trainingParts.push(`темп ${PACE_PROMPT_LABEL[input.preferredPace] || input.preferredPace}`);
  if (input.trainingFocus) {
    trainingParts.push(`фокус ${TRAINING_FOCUS_LABEL[input.trainingFocus as TrainingFocus] || input.trainingFocus}`);
  }
  if (trainingParts.length) lines.push(`Профиль тренировок: ${trainingParts.join(", ")}.`);
  if (input.topUpHints?.length) {
    lines.push(`Безопасные варианты добора (не противоречь им): ${input.topUpHints.join("; ")}.`);
  }
  lines.push(`Аллергии и непереносимости (СТРОГО НЕ ПРЕДЛАГАТЬ): ${input.allergies || "нет"}.`);
  lines.push(`Нелюбимые продукты (НЕ предлагать): ${input.dislikedFoods || "нет"}.`);
  lines.push(`Любимые продукты: ${input.favoriteFoods || "не указаны"}.`);
  lines.push(`Предпочтительные кухни: ${input.cuisines || "обычная домашняя"}.`);
  lines.push(`Подтверждённые медправила (справочно): ${input.medicalFlags || "нет"}.`);
  if (input.cycleNote) lines.push(`Контекст цикла: ${input.cycleNote}.`);
  if (input.constraintsNotes?.trim()) lines.push(`Заметки и спорт/режим пользователя: ${input.constraintsNotes.trim()}.`);
  lines.push(`Вопрос пользователя: ${input.question || "нет"}`);
  return lines.join("\n");
}

export interface MacroTopUpContextInput {
  goalMode: GoalMode;
  healthState: HealthState;
  remaining: { kcal: number; protein_g: number; fat_g: number; carbs_g: number };
  candidates: Array<{ name: string; portion: string; protein_g: number; fat_g: number; carbs_g: number; kcal: number }>;
}

export function buildMacroTopUpPrompt(input: MacroTopUpContextInput): string {
  const list = input.candidates
    .map(
      (c, i) =>
        `${i}: ${c.name} (${c.portion}) - ${Math.round(c.kcal)} ккал, Б ${Math.round(c.protein_g)} г, Ж ${c.fat_g < 1 ? "меньше 1" : Math.round(c.fat_g)} г, У ${Math.round(c.carbs_g)} г`,
    )
    .join("\n");
  return `Цель: ${GOAL_LABEL[input.goalMode] || GOAL_LABEL.maintain}.
Состояние: ${input.healthState === "flare" ? "обострение" : "спокойно"}.
Остатки: ${Math.round(input.remaining.kcal)} ккал, белок ${Math.round(input.remaining.protein_g)} г, жиры ${Math.round(input.remaining.fat_g)} г, углеводы ${Math.round(input.remaining.carbs_g)} г.
Безопасные кандидаты:
${list}`;
}

export interface WorkoutPlannerContextInput {
  weekStart: string;
  goalMode: GoalMode;
  goalDetail?: string;
  healthState: HealthState;
  venue: TrainingVenue;
  trainingFocus?: TrainingFocus | string;
  stepsGoalMin: number;
  stepsGoalMax: number;
  kcalTarget?: number;
  proteinTarget?: number;
  fatTarget?: number;
  carbsTarget?: number;
  avgKcal7d: number | null;
  avgProtein7d: number | null;
  avgCarbs7d?: number | null;
  avgFat7d?: number | null;
  avgWaterMl7d?: number | null;
  waterGoalMl?: number;
  avgSteps: number | null;
  weightTrendKg: number | null;
  checkin: HealthCheckin | null;
  profile: Partial<HealthProfile>;
  medicalGuidance?: MedicalGuidance;
  weatherSummary?: string;
  recoveryMetrics?: string;
  cycleNote?: string;
  sex?: Sex | null;
  isLateEvening?: boolean;
  safeExerciseIds?: string[];
  safeExercises?: Array<{
    id: string;
    title: string;
    kind: string;
    params: { sets: string; reps: string };
  }>;
}

const EQUIPMENT_PROMPT_LABEL: Record<string, string> = {
  walking_only: "только ходьба",
  home_bodyweight: "дом, свой вес",
  home_gear: "домашний инвентарь",
  gym: "тренажёрный зал",
  home: "дома",
};

const FITNESS_PROMPT_LABEL: Record<string, string> = {
  beginner: "новичок",
  intermediate: "средний",
  advanced: "продвинутый",
};

const PACE_PROMPT_LABEL: Record<string, string> = {
  gentle: "Лайт (восстановление)",
  moderate: "Рабочий (обычный)",
  steady: "На максимум (прогресс)",
};

export const TRAINING_FOCUS_LABEL: Record<TrainingFocus, string> = {
  full_body: "Всё тело и рельеф",
  glutes_legs: "Ягодицы и ноги",
  chest_arms: "Грудь, плечи и руки",
  back_posture: "Спина и осанка",
  core_fatloss: "Живот и жиросжигание",
  martial_arts: "Единоборства и ОФП",
};

export function buildWorkoutPlannerPrompt(input: WorkoutPlannerContextInput): string {
  const medBlock = formatMedicalGuidanceForPrompt(input.medicalGuidance, "workout");
  const catalogLines = input.safeExercises?.length
    ? input.safeExercises.map((e) => `${e.id} — ${e.title} [${e.kind}, ${e.params.sets}, ${e.params.reps}]`).join("\n")
    : "";
  const focusKey = (input.trainingFocus || input.profile.training_focus || "full_body") as TrainingFocus;
  const nutritionTargetsParts: string[] = [];
  if (input.kcalTarget != null) nutritionTargetsParts.push(`${Math.round(input.kcalTarget)} ккал`);
  if (input.proteinTarget != null) nutritionTargetsParts.push(`Б ${Math.round(input.proteinTarget)} г`);
  if (input.fatTarget != null) nutritionTargetsParts.push(`Ж ${Math.round(input.fatTarget)} г`);
  if (input.carbsTarget != null) nutritionTargetsParts.push(`У ${Math.round(input.carbsTarget)} г`);
  if (input.waterGoalMl != null) nutritionTargetsParts.push(`вода ${Math.round(input.waterGoalMl)} мл`);

  const avg7dParts: string[] = [];
  if (input.avgKcal7d != null) avg7dParts.push(`${Math.round(input.avgKcal7d)} ккал`);
  if (input.avgKcal7d != null || input.avgProtein7d != null) avg7dParts.push(`${Math.round(input.avgProtein7d ?? 0)} г белка`);
  if (input.avgFat7d != null) avg7dParts.push(`Ж ${Math.round(input.avgFat7d)} г`);
  if (input.avgCarbs7d != null) avg7dParts.push(`У ${Math.round(input.avgCarbs7d)} г`);
  if (input.avgWaterMl7d != null) avg7dParts.push(`вода ${Math.round(input.avgWaterMl7d)} мл`);

  const lines = [
    `7-дневный план начиная с ${input.weekStart}.`,
    input.isLateEvening
      ? `Время старта плана (isLateEvening): поздний вечер — день 0 (${input.weekStart}) сделай лёгким вечерним отдыхом или мягкой разминкой ("is_rest": true, "sessions": [] или 10-15 мин разгрузка), а первую полноценную силовую поставь на завтра (день 1).`
      : "",
    `Цель: ${GOAL_LABEL[input.goalMode] || GOAL_LABEL.maintain}.`,
    input.goalDetail ? `Конкретная цель пользователя: ${input.goalDetail}.` : "",
    `Фокус тела / цель тренировок: ${TRAINING_FOCUS_LABEL[focusKey] || focusKey}.`,
    `Состояние здоровья: ${input.healthState === "flare" ? "обострение (только щадящий режим)" : "спокойно"}.`,
    `Предпочитаемая площадка: ${input.venue}.`,
    input.profile.equipment ? `Инвентарь: ${EQUIPMENT_PROMPT_LABEL[input.profile.equipment] || input.profile.equipment}.` : "",
    input.profile.fitness_level
      ? `Уровень подготовки: ${FITNESS_PROMPT_LABEL[input.profile.fitness_level] || input.profile.fitness_level}.`
      : "",
    input.profile.preferred_pace
      ? `Предпочитаемый темп: ${PACE_PROMPT_LABEL[input.profile.preferred_pace] || input.profile.preferred_pace}.`
      : "",
    input.sex ? `Пол: ${input.sex === "male" ? "мужчина" : input.sex === "female" ? "женщина" : "другой"}.` : "",
    `Дневная цель шагов: ${input.stepsGoalMin}-${input.stepsGoalMax}.`,
    nutritionTargetsParts.length ? `Цели питания: ${nutritionTargetsParts.join(", ")}.` : "",
    avg7dParts.length ? `Среднее за 7 дней: ${avg7dParts.join(", ")}.` : "",
    input.avgSteps != null ? `Средние шаги: ${Math.round(input.avgSteps)}.` : "",
    input.weightTrendKg != null ? `Тренд веса за неделю: ${input.weightTrendKg > 0 ? "+" : ""}${input.weightTrendKg} кг.` : "",
    input.checkin
      ? `Самочувствие: энергия ${input.checkin.energy}/5, настроение ${input.checkin.mood}/5, сон ${input.checkin.sleep_hours ?? "не указан"} ч.`
      : "",
    input.recoveryMetrics ? `Данные трекера (сон/стресс/пульс): ${input.recoveryMetrics}.` : "",
    input.weatherSummary ? `Погода: ${input.weatherSummary}.` : "",
    input.cycleNote ? `Фаза цикла: ${input.cycleNote}.` : "",
    input.profile.constraints_notes?.trim() ? `Спорт, график и заметки режима: ${input.profile.constraints_notes.trim()}.` : "",
    input.profile.injuries?.trim() ? `Ограничения / особенности опорно-двигательного аппарата: ${input.profile.injuries.trim()}.` : "",
    medBlock || "",
    catalogLines
      ? `Разрешённые упражнения (используй точные exercise_id):\n${catalogLines}`
      : input.safeExerciseIds?.length
        ? `Разрешённые exercise_id: ${input.safeExerciseIds.join(", ")}.`
        : "",
  ];
  return lines.filter(Boolean).join("\n");
}

export function buildActivityVisionPrompt(devicePreset: DevicePreset | null, extraHint = ""): string {
  const lines = ["Извлеки показатели активности и сна со скриншота."];
  if (devicePreset === "ticwatch_mobvoi") {
    lines.push("Источник: Mobvoi Health или Sleep as Android (TicWatch Pro 3 Ultra).");
  }
  if (extraHint) lines.push(extraHint);
  return lines.join("\n");
}
