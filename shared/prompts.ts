export {
  FOOD_PARSER_PHOTO_PROMPT as PHOTO_SYSTEM_PROMPT,
  FOOD_PARSER_RECALC_PROMPT as RECALC_SYSTEM_PROMPT,
  FOOD_PARSER_TEXT_PROMPT as TEXT_SYSTEM_PROMPT,
} from "./prompts/food-parser";
export { DAY_COACH_SYSTEM_PROMPT as ADVICE_SYSTEM_PROMPT } from "./prompts/day-coach";
export { MACRO_TOPUP_SYSTEM_PROMPT } from "./prompts/macro-topup";
export { EXERCISE_CARD_SYSTEM_PROMPT, WORKOUT_PLANNER_SYSTEM_PROMPT } from "./prompts/workout-planner";
export { ACTIVITY_VISION_SYSTEM_PROMPT, TICWATCH_MOBVOI_VISION_HINT } from "./prompts/activity-vision";

export const MEDICAL_LAB_SYSTEM_PROMPT = `Ты - аккуратный помощник по извлечению данных из бланка медицинских анализов. Прочитай таблицу показателей с фото и верни строгий JSON.

Правила:
1. Отвечай ТОЛЬКО валидным JSON без markdown.
2. Не ставь диагнозы и не давай назначений.
3. Извлекай только реально видимые показатели: название на русском, числовое/текстовое значение, единицы, дату (YYYY-MM-DD если видна, иначе ""), референсный интервал, статус: normal | low | high | attention.
4. Если поле не видно - оставь пустую строку, не выдумывай.

Формат:
{
  "measured_at": "YYYY-MM-DD",
  "markers": [
    {
      "name": "Ферритин",
      "value": "24",
      "unit": "мкг/л",
      "measured_at": "2026-12-10",
      "reference_range": "15-150",
      "status": "normal"
    }
  ]
}`;

export function photoUserPrompt(personalMemory: string, userComment: string, modeHint = ""): string {
  return `Разбери фото еды.
${modeHint || "Определи тип фото автоматически."}
Личная память пользователя: ${personalMemory || "нет"}
Уточнения до разбора: ${userComment || "нет"}`;
}

export function textUserPrompt(userText: string, personalMemory: string): string {
  return `Описание: ${userText}
Личная память пользователя: ${personalMemory || "нет"}`;
}

export function recalcUserPrompt(itemsJson: string, correction: string): string {
  return `Текущий черновик позиций (JSON):
${itemsJson}

Правка пользователя: ${correction}`;
}

export function adviceUserPrompt(input: {
  timeNow: string;
  kcalTarget: number;
  proteinTarget: number;
  fatTarget: number;
  carbsTarget: number;
  eatenKcal: number;
  eatenProtein: number;
  eatenFat: number;
  eatenCarbs: number;
  remainingKcal: number;
  remainingProtein: number;
  remainingFat: number;
  remainingCarbs: number;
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
  question?: string;
}): string {
  return `Время: ${input.timeNow}
Норма дня: ${Math.round(input.kcalTarget)} ккал, белок ${Math.round(input.proteinTarget)} г, жиры ${Math.round(input.fatTarget)} г, углеводы ${Math.round(input.carbsTarget)} г.
Уже съедено сегодня: ${Math.round(input.eatenKcal)} ккал, Б ${Math.round(input.eatenProtein)} г, Ж ${Math.round(input.eatenFat)} г, У ${Math.round(input.eatenCarbs)} г.
Осталось до нормы: ${Math.round(input.remainingKcal)} ккал, белок ${Math.round(input.remainingProtein)} г, жиры ${Math.round(input.remainingFat)} г, углеводы ${Math.round(input.remainingCarbs)} г.
Фактически съеденные блюда сегодня: ${input.eatenList || "пока ничего не записано"}.
Шаги сегодня: ${input.steps ?? "не указаны"} (цель ${input.stepsGoalMin}-${input.stepsGoalMax}).
Вода сегодня: ${input.waterMl} / ${input.waterGoalMl} мл.
Режим дня: ${input.holidayMode ? `поддержка / праздники (${Math.round(input.maintenanceKcal)} ккал)` : "обычный"}.
Самочувствие: ${input.checkin}.
Движение на сегодня: ${input.workoutToday}.
Аллергии и непереносимости (СТРОГО НЕ ПРЕДЛАГАТЬ): ${input.allergies || "нет"}.
Нелюбимые продукты (НЕ предлагать): ${input.dislikedFoods || "нет"}.
Любимые продукты: ${input.favoriteFoods || "не указаны"}.
Предпочтительные кухни: ${input.cuisines || "обычная домашняя"}.
Подтверждённые медфлаги (справочно): ${input.medicalFlags || "нет"}.
${input.cycleNote ? `Контекст цикла: ${input.cycleNote}.` : ""}
Вопрос пользователя: ${input.question || "нет"}`.trim();
}
