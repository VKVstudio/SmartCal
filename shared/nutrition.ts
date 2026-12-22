import type { ActivityLevel, GoalMode, HealthState, MealType, NutritionSource, Per100g, RecognitionItem, RecognitionTotals, Sex } from "./types";
import type { MedicalFlags } from "./medical-rules";
import { sanitizeDishName } from "./sanitize";

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function round0(n: number): number {
  return Math.round(n);
}

export function emptyTotals(): RecognitionTotals {
  return { kcal: 0, protein_g: 0, fat_g: 0, carbs_g: 0 };
}

export function emptyPer100g(): Per100g {
  return { kcal: 0, protein_g: 0, fat_g: 0, carbs_g: 0, fiber_g: 0 };
}

export function sumItems(items: Array<Pick<RecognitionItem, "kcal" | "protein_g" | "fat_g" | "carbs_g">>): RecognitionTotals {
  return items.reduce<RecognitionTotals>(
    (acc, item) => ({
      kcal: acc.kcal + (Number(item.kcal) || 0),
      protein_g: acc.protein_g + (Number(item.protein_g) || 0),
      fat_g: acc.fat_g + (Number(item.fat_g) || 0),
      carbs_g: acc.carbs_g + (Number(item.carbs_g) || 0),
    }),
    emptyTotals(),
  );
}

export function roundTotals(t: RecognitionTotals): RecognitionTotals {
  return {
    kcal: round0(t.kcal),
    protein_g: round1(t.protein_g),
    fat_g: round1(t.fat_g),
    carbs_g: round1(t.carbs_g),
  };
}

export function remainingTotals(target: RecognitionTotals, eaten: RecognitionTotals): RecognitionTotals {
  return {
    kcal: round0(target.kcal - eaten.kcal),
    protein_g: round1(target.protein_g - eaten.protein_g),
    fat_g: round1(target.fat_g - eaten.fat_g),
    carbs_g: round1(target.carbs_g - eaten.carbs_g),
  };
}

/**
 * Exact Atwater 4-9-4 formula (with optional fiber adjustment only when fiber > 0 on labels).
 * For estimated/catalog items, server strictly computes kcal = round(4*P + 9*F + 4*C)
 * so displayed kcal always matches displayed БЖУ with zero discrepancy.
 */
export function atwaterKcal(protein_g: number, fat_g: number, carbs_g: number, fiber_g = 0): number {
  const p = Math.max(0, Number(protein_g) || 0);
  const f = Math.max(0, Number(fat_g) || 0);
  const c = Math.max(0, Number(carbs_g) || 0);
  const fiber = Math.max(0, Number(fiber_g) || 0);
  if (fiber > 0) {
    return Math.round(4 * p + 9 * f + 4 * Math.max(0, c - fiber) + 2 * fiber);
  }
  return Math.round(4 * p + 9 * f + 4 * c);
}

export function kcalDiscrepancy(modelKcal: number, calcKcal: number): { abs: number; ratio: number } {
  const abs = Math.abs((Number(modelKcal) || 0) - (Number(calcKcal) || 0));
  const ratio = abs / Math.max(Number(calcKcal) || 0, 1);
  return { abs, ratio };
}

export function applyCaloriePolicy(input: {
  source: NutritionSource;
  kcal: number;
  protein_g: number;
  fat_g: number;
  carbs_g: number;
  fiber_g?: number;
}): { kcal: number; kcal_warning: boolean; kcal_calc: number } {
  const fiber = Math.max(0, Number(input.fiber_g) || 0);
  const protein_g = Math.max(0, Number(input.protein_g) || 0);
  const fat_g = Math.max(0, Number(input.fat_g) || 0);
  const carbs_g = Math.max(0, Number(input.carbs_g) || 0);
  const kcal_calc = atwaterKcal(protein_g, fat_g, carbs_g, input.source === "label" ? fiber : 0);
  const model = Math.max(0, round0(Number(input.kcal) || 0));

  if (input.source === "label") {
    const { ratio } = kcalDiscrepancy(model, kcal_calc);
    return { kcal: model || kcal_calc, kcal_warning: ratio > 0.15, kcal_calc };
  }

  // Strict 4-9-4 unification for estimated and catalog items (no 144 vs 150.5 drift).
  return { kcal: kcal_calc, kcal_warning: false, kcal_calc };
}

export function derivePer100g(item: {
  grams: number;
  kcal: number;
  protein_g: number;
  fat_g: number;
  carbs_g: number;
  fiber_g?: number;
}): Per100g {
  const grams = Number(item.grams) || 0;
  const factor = grams > 0 ? 100 / grams : 1;
  return {
    kcal: round2((Number(item.kcal) || 0) * factor),
    protein_g: round2((Number(item.protein_g) || 0) * factor),
    fat_g: round2((Number(item.fat_g) || 0) * factor),
    carbs_g: round2((Number(item.carbs_g) || 0) * factor),
    fiber_g: round2((Number(item.fiber_g) || 0) * factor),
  };
}

export function normalizePer100g(input: unknown, fallback?: Per100g): Per100g {
  if (!input || typeof input !== "object") return fallback ? { ...fallback } : emptyPer100g();
  const row = input as Record<string, unknown>;
  const num = (value: unknown, alt = 0) => {
    const n = typeof value === "number" ? value : typeof value === "string" ? Number(value.replace(",", ".")) : NaN;
    return Number.isFinite(n) ? Math.max(0, n) : alt;
  };
  return {
    kcal: round2(num(row.kcal, fallback?.kcal ?? 0)),
    protein_g: round2(num(row.protein_g, fallback?.protein_g ?? 0)),
    fat_g: round2(num(row.fat_g, fallback?.fat_g ?? 0)),
    carbs_g: round2(num(row.carbs_g, fallback?.carbs_g ?? 0)),
    fiber_g: round2(num(row.fiber_g, fallback?.fiber_g ?? 0)),
  };
}

export function portionFromPer100g(per: Per100g, grams: number): {
  grams: number;
  kcal: number;
  protein_g: number;
  fat_g: number;
  carbs_g: number;
  fiber_g: number;
} {
  const weight = Math.max(0, Number(grams) || 0);
  const factor = weight / 100;
  return {
    grams: round1(weight),
    kcal: round0(per.kcal * factor),
    protein_g: round1(per.protein_g * factor),
    fat_g: round1(per.fat_g * factor),
    carbs_g: round1(per.carbs_g * factor),
    fiber_g: round1(per.fiber_g * factor),
  };
}

export function resolvePer100g(item: {
  grams: number;
  kcal: number;
  protein_g: number;
  fat_g: number;
  carbs_g: number;
  fiber_g?: number;
  per_100g?: Per100g | null;
}): Per100g {
  if (item.per_100g && (item.per_100g.protein_g || item.per_100g.fat_g || item.per_100g.carbs_g || item.per_100g.kcal || item.per_100g.fiber_g)) {
    return normalizePer100g(item.per_100g);
  }
  return derivePer100g(item);
}

export function applyPortionMath<T extends {
  grams: number;
  kcal: number;
  protein_g: number;
  fat_g: number;
  carbs_g: number;
  fiber_g?: number;
  per_100g?: Per100g | null;
  source?: NutritionSource;
  kcal_warning?: boolean;
}>(item: T, nextGrams = item.grams): T & {
  fiber_g: number;
  per_100g: Per100g;
  source: NutritionSource;
  kcal_warning: boolean;
} {
  const source: NutritionSource =
    item.source === "label" ? "label" : item.source === "catalog" ? "catalog" : "estimated";
  const per = resolvePer100g(item);
  const portion = portionFromPer100g(per, nextGrams);
  const policy = applyCaloriePolicy({
    source,
    kcal: portion.kcal,
    protein_g: portion.protein_g,
    fat_g: portion.fat_g,
    carbs_g: portion.carbs_g,
    fiber_g: portion.fiber_g,
  });
  const nextPer = { ...per };
  if (source !== "label") {
    nextPer.kcal = atwaterKcal(nextPer.protein_g, nextPer.fat_g, nextPer.carbs_g, 0);
  }
  return {
    ...item,
    grams: portion.grams,
    kcal: policy.kcal,
    protein_g: portion.protein_g,
    fat_g: portion.fat_g,
    carbs_g: portion.carbs_g,
    fiber_g: portion.fiber_g,
    per_100g: nextPer,
    source,
    kcal_warning: policy.kcal_warning,
  };
}

export function scaleItem<T extends {
  grams: number;
  kcal: number;
  protein_g: number;
  fat_g: number;
  carbs_g: number;
  fiber_g?: number;
  per_100g?: Per100g | null;
  source?: NutritionSource;
  kcal_warning?: boolean;
}>(item: T, nextGrams: number): T {
  const grams = Math.max(0, nextGrams);
  if (item.per_100g || item.source) {
    return applyPortionMath(item, grams);
  }
  if (!item.grams || item.grams <= 0) {
    return { ...item, grams: round1(grams) };
  }
  const per = derivePer100g(item);
  return applyPortionMath({ ...item, per_100g: per, source: item.source ?? "estimated" }, grams);
}

export function capitalizeDishName(name: string): string {
  return sanitizeDishName(name);
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function todayInTimeZone(timeZone: string, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export function hourInTimeZone(timeZone: string, now = new Date()): number {
  try {
    const str = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      hour12: false,
    }).format(now);
    const h = Number(str);
    return Number.isFinite(h) ? h % 24 : now.getHours();
  } catch {
    return now.getHours();
  }
}

export function minutesInTimeZone(timeZone: string, now = new Date()): number {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(now);
    const h = Number(parts.find((p) => p.type === "hour")?.value ?? NaN);
    const m = Number(parts.find((p) => p.type === "minute")?.value ?? NaN);
    if (Number.isFinite(h) && Number.isFinite(m)) {
      return (h % 24) * 60 + m;
    }
  } catch {
    // fall through
  }
  return now.getHours() * 60 + now.getMinutes();
}

/**
 * Logical waking day ("sleep-to-sleep") in user's timezone.
 * When cutoff > 00:00 (e.g. 04:30), post-midnight times before that cutoff
 * belong to the previous calendar day.
 */
export function logicalTodayInTimeZone(
  timeZone: string,
  dayCutoffHour = 0,
  now = new Date(),
  dayCutoffMin = 0,
): string {
  const cal = todayInTimeZone(timeZone, now);
  const cutoffH = Math.min(8, Math.max(0, Math.round(Number(dayCutoffHour) || 0)));
  const cutoffM = Math.min(59, Math.max(0, Math.round(Number(dayCutoffMin) || 0)));
  const totalCutoff = cutoffH * 60 + cutoffM;
  if (totalCutoff <= 0) return cal;
  return minutesInTimeZone(timeZone, now) < totalCutoff ? addDaysIso(cal, -1) : cal;
}

/** Smart meal type detection based on local time and existing meals logged today. */
export function suggestMealType(hour: number, existingTypes: MealType[] = []): MealType {
  const hasBreakfast = existingTypes.includes("breakfast");
  const hasLunch = existingTypes.includes("lunch");
  const hasDinner = existingTypes.includes("dinner");

  if (hour >= 5 && hour < 11) {
    return hasBreakfast ? "snack" : "breakfast";
  }
  if (hour >= 11 && hour < 16) {
    // If lunch is already logged, never suggest breakfast after lunch!
    if (hasLunch) return "snack";
    return "lunch";
  }
  if (hour >= 16 && hour < 21) {
    if (hasDinner) return "snack";
    return "dinner";
  }
  return "snack";
}

/**
 * Chronology-based meal type classification by day rhythm.
 * - First substantial meal (>= 200 kcal) -> breakfast (even at 12:00-14:00)
 * - Light start (< 200 kcal) -> snack
 * - Within <= 120 min of previous meal: >= 220 kcal -> second_breakfast, else snack
 * - Later meals: >= 300 kcal without lunch -> lunch; >= 280 kcal with lunch without dinner -> dinner; else snack
 */
export function classifyMealTypeByRhythm(input: {
  eatenAtMs: number;
  kcal: number;
  existingMeals: Array<{ eatenAtMs: number; meal_type: MealType; kcal: number }>;
  wakeTime?: string | null;
}): MealType {
  const sorted = [...input.existingMeals].sort((a, b) => a.eatenAtMs - b.eatenAtMs);
  const hasBreakfast = sorted.some((m) => m.meal_type === "breakfast");
  const hasLunch = sorted.some((m) => m.meal_type === "lunch");
  const hasDinner = sorted.some((m) => m.meal_type === "dinner");

  if (!hasBreakfast) {
    if (input.kcal >= 200) return "breakfast";
    return "snack";
  }

  const prev = sorted[sorted.length - 1];
  const gapMin = prev ? (input.eatenAtMs - prev.eatenAtMs) / 60_000 : Infinity;

  if (gapMin >= 0 && gapMin <= 120) {
    return input.kcal >= 220 ? "second_breakfast" : "snack";
  }

  if (!hasLunch && input.kcal >= 300) return "lunch";
  if (hasLunch && !hasDinner && input.kcal >= 280) return "dinner";
  if (!hasLunch && gapMin > 180 && input.kcal >= 220) return "lunch";
  return "snack";
}

export function addDaysIso(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function eachDate(from: string, to: string): string[] {
  const out: string[] = [];
  let cursor = from;
  while (cursor <= to) {
    out.push(cursor);
    cursor = addDaysIso(cursor, 1);
    if (out.length > 400) break;
  }
  return out;
}

const ACTIVITY_FACTORS: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
};

export interface ActivityBridge {
  needed_extra_kcal: number;
  suggested_steps_min: number;
  suggested_steps_max: number;
  suggested_workouts_per_week: number;
  projected_months: number;
  text: string;
}

export interface MifflinInput {
  sex: Sex | null;
  age: number;
  height_cm: number;
  weight_kg: number;
  activity_level: ActivityLevel;
  goal_mode: GoalMode;
  target_weight_kg?: number | null;
  target_months?: number | null;
  has_gentle_medical?: boolean;
  medical_flags?: Partial<MedicalFlags> | null;
  health_state?: HealthState | null;
  steps_goal_min?: number | null;
  training_venue?: string | null;
  equipment?: string | null;
  preferred_pace?: string | null;
}

export interface MifflinTargetsResult {
  bmr: number;
  maintenance_kcal: number;
  kcal_target: number;
  protein_g: number;
  fat_g: number;
  carbs_g: number;
  water_goal_ml: number;
  recommended_steps_min: number;
  recommended_steps_max: number;
  daily_delta_kcal: number;
  weekly_rate_kg: number;
  realistic_months: number | null;
  pace_warning: string | null;
  summary_text: string;
  health_adjustments: string[];
  activity_bridge?: ActivityBridge | null;
}

export type MifflinTargets = MifflinTargetsResult;

function formatRuInt(value: number): string {
  return new Intl.NumberFormat("ru-RU").format(Math.round(value));
}

export function recommendStepsRange(
  activity: ActivityLevel,
  goalMode: GoalMode,
  _hasGentleMedical = false,
  isGym = false,
  preferredPace: string | null = "moderate",
): { min: number; max: number } {
  if (preferredPace === "steady") {
    const steadyMap: Record<ActivityLevel, [number, number]> = {
      sedentary: isGym || goalMode === "lose" ? [9000, 13000] : [8500, 12000],
      light: [9500, 13500],
      moderate: [10000, 14000],
      active: [10500, 14500],
    };
    const [min, max] = steadyMap[activity] ?? steadyMap.sedentary;
    return { min, max };
  }
  if (preferredPace === "gentle") {
    const gentleMap: Record<ActivityLevel, [number, number]> = {
      sedentary: [5500, 8500],
      light: [5500, 8500],
      moderate: [6500, 9500],
      active: [6500, 9500],
    };
    const [min, max] = gentleMap[activity] ?? gentleMap.sedentary;
    return { min, max };
  }
  const base: Record<ActivityLevel, [number, number]> = {
    sedentary: [7000, 10000],
    light: [8000, 11000],
    moderate: [8500, 12000],
    active: [9500, 13000],
  };
  let [min, max] = base[activity] ?? base.sedentary;
  if (goalMode === "lose") {
    if (activity === "sedentary") {
      [min, max] = isGym ? [7500, 10500] : [7000, 10000];
    } else if (activity === "light") {
      [min, max] = [8000, 11000];
    } else if (activity === "moderate") {
      [min, max] = [8500, 12000];
    } else {
      [min, max] = [9500, 13000];
    }
  } else if (goalMode === "gain" || goalMode === "health") {
    if (activity === "sedentary") {
      [min, max] = isGym ? [6500, 9000] : [6000, 8500];
    } else if (activity === "light") {
      [min, max] = [6500, 9000];
    } else {
      max = Math.min(max, 10000);
      min = Math.min(min, max - 2000);
    }
  }
  return { min, max };
}

export function formatGoalTargetSummary(input: {
  goalMode: GoalMode;
  currentWeightKg?: number | null;
  targetWeightKg?: number | null;
  targetMonths?: number | null;
  goalNote?: string | null;
}): string {
  const parts: string[] = [];
  const cur = input.currentWeightKg != null && Number.isFinite(Number(input.currentWeightKg)) ? Number(input.currentWeightKg) : null;
  const target = input.targetWeightKg != null && Number.isFinite(Number(input.targetWeightKg)) ? Number(input.targetWeightKg) : null;
  const months = input.targetMonths != null && Number.isFinite(Number(input.targetMonths)) && Number(input.targetMonths) > 0 ? Number(input.targetMonths) : null;
  if (target != null && cur != null) {
    const diff = round1(target - cur);
    const diffLabel = Math.abs(diff) < 0.2 ? "удержание веса" : `${diff > 0 ? "+" : "−"}${Math.abs(diff).toFixed(Math.abs(diff) % 1 === 0 ? 0 : 1)} кг`;
    parts.push(`${cur.toFixed(cur % 1 === 0 ? 0 : 1)} → ${target.toFixed(target % 1 === 0 ? 0 : 1)} кг (${diffLabel}${months ? ` за ${months} мес.` : ""})`);
  } else if (target != null) {
    parts.push(`целевой вес ${target.toFixed(target % 1 === 0 ? 0 : 1)} кг${months ? ` за ${months} мес.` : ""}`);
  } else if (months != null) {
    parts.push(`срок ${months} мес.`);
  }
  if (input.goalNote && input.goalNote.trim()) {
    parts.push(input.goalNote.trim());
  }
  if (!parts.length) {
    const fallback: Record<GoalMode, string> = {
      lose: "похудение в комфортном темпе",
      maintain: "поддержание веса и рекомпозиция",
      gain: "плавный набор массы",
      health: "здоровье и ровная энергия",
    };
    return fallback[input.goalMode] || fallback.maintain;
  }
  return parts.join("; ");
}

/**
 * Mifflin-St Jeor daily calorie, macro & realistic step target calculator.
 */
export function calculateMifflinTargets(input: MifflinInput): MifflinTargetsResult {
  const weight = clamp(Number(input.weight_kg) || 70, 35, 250);
  const height = clamp(Number(input.height_cm) || 170, 130, 225);
  const age = clamp(Number(input.age) || 35, 14, 95);
  const sexOffset = input.sex === "female" ? -161 : input.sex === "male" ? 5 : -78;
  const bmr = 10 * weight + 6.25 * height - 5 * age + sexOffset;
  const factor = ACTIVITY_FACTORS[input.activity_level] ?? 1.2;

  const targetWeightRaw =
    input.target_weight_kg != null && Number.isFinite(Number(input.target_weight_kg))
      ? clamp(Number(input.target_weight_kg), 30, 250)
      : null;
  const targetMonthsRaw =
    input.target_months != null && Number.isFinite(Number(input.target_months)) && Number(input.target_months) > 0
      ? clamp(Number(input.target_months), 0.5, 36)
      : null;

  // Auto-infer effective direction from target_weight_kg vs weight_kg when both exist
  const effectiveGoalMode: GoalMode =
    targetWeightRaw != null
      ? targetWeightRaw < weight - 0.5
        ? "lose"
        : targetWeightRaw > weight + 0.5
          ? "gain"
          : input.goal_mode
      : input.goal_mode;

  const isFlare = input.health_state === "flare" || Boolean(input.medical_flags?.flareMode);
  const hasIron = Boolean(input.medical_flags?.ironDeficiency);
  const hasGentle = Boolean(
    input.has_gentle_medical ||
      input.medical_flags?.fatigable ||
      input.medical_flags?.noOverheating ||
      input.medical_flags?.noValsalva ||
      input.medical_flags?.gentleGi,
  );
  const health_adjustments: string[] = [];

  const isGym = input.training_venue === "gym" || input.equipment === "gym";
  const isHomeGear = !isGym && input.equipment === "home_gear";
  const pace = input.preferred_pace === "steady" || input.preferred_pace === "gentle" ? input.preferred_pace : "moderate";

  let steps = recommendStepsRange(input.activity_level, effectiveGoalMode, hasGentle || hasIron || isFlare, isGym, pace);
  if (isFlare) {
    steps = { min: Math.min(steps.min, 3500), max: Math.min(steps.max, 6000) };
  } else if (hasIron) {
    steps = { min: Math.min(steps.min, 6000), max: Math.min(steps.max, 8500) };
  }

  let walkBonusKcal = 0;
  let trainingBonusKcal = 0;
  if (input.activity_level === "sedentary" && !isFlare) {
    const recMid = Math.round((steps.min + steps.max) / 2);
    const plannedStepsMid =
      input.steps_goal_min != null && Number.isFinite(Number(input.steps_goal_min)) && Number(input.steps_goal_min) > recMid
        ? Number(input.steps_goal_min)
        : recMid;
    const extraSteps = Math.max(0, Math.min(9000, plannedStepsMid - 3000));
    walkBonusKcal = extraSteps > 0 ? Math.round(((extraSteps / 1000) * weight * 0.45) / 10) * 10 : 0;
    if (isGym) {
      trainingBonusKcal = pace === "steady" ? 200 : pace === "gentle" ? 90 : 140;
    } else if (isHomeGear) {
      trainingBonusKcal = pace === "steady" ? 130 : pace === "gentle" ? 60 : 90;
    }
  }

  const maintenance = Math.round((bmr * factor + walkBonusKcal + trainingBonusKcal) / 10) * 10;

  const baseMinSafe = input.sex === "female" ? 1250 : input.sex === "male" ? 1500 : 1400;
  const minSafeKcal =
    hasIron || isFlare
      ? Math.min(maintenance, input.sex === "female" ? 1400 : input.sex === "male" ? 1650 : 1500)
      : baseMinSafe;
  const maxDeficit = isFlare ? 250 : hasIron ? 380 : hasGentle ? 600 : 800;
  const maxSurplus = 450;

  let target = maintenance;
  let pace_warning: string | null = null;
  let realistic_months: number | null = targetMonthsRaw;
  let activity_bridge: ActivityBridge | null = null;

  if (targetWeightRaw != null && targetMonthsRaw != null) {
    const deltaKg = round1(targetWeightRaw - weight);
    const days = Math.max(14, Math.round(targetMonthsRaw * 30));
    const rawDailyDelta = Math.round((deltaKg * 7700) / days / 10) * 10;

    if (deltaKg < -0.2) {
      const desiredDeficit = Math.abs(rawDailyDelta);
      const clampedDeficit = clamp(desiredDeficit, 200, maxDeficit);
      target = Math.max(minSafeKcal, Math.round((maintenance - clampedDeficit) / 10) * 10);
      const appliedDeficit = Math.max(0, maintenance - target);
      if (desiredDeficit > appliedDeficit + 60 && !isFlare) {
        const needed_extra_kcal = Math.max(70, Math.round((desiredDeficit - appliedDeficit) / 10) * 10);
        const kcalPer1kSteps = Math.max(25, weight * 0.45);
        const workoutDailyBridge = trainingBonusKcal > 0 ? 0 : 120;
        const stepKcalNeeded = Math.max(60, needed_extra_kcal - workoutDailyBridge);
        const extraStepsNeeded = Math.ceil(((stepKcalNeeded / kcalPer1kSteps) * 1000) / 500) * 500;
        const baseSteps = Math.max(steps.min, Number(input.steps_goal_min) || steps.min);
        const suggested_steps_min = Math.round(clamp(baseSteps + extraStepsNeeded, Math.max(9000, baseSteps + 1000), 12000) / 500) * 500;
        const suggested_steps_max = Math.round(clamp(suggested_steps_min + 2000, suggested_steps_min + 1500, 14000) / 500) * 500;
        const extraStepsGain = Math.max(0, suggested_steps_min - baseSteps);
        const bridgedExtraKcal = Math.round((extraStepsGain / 1000) * kcalPer1kSteps) + workoutDailyBridge;
        const effectiveTotalDeficit = Math.min(desiredDeficit, appliedDeficit + bridgedExtraKcal);
        const projected_months =
          effectiveTotalDeficit >= 150
            ? round1((Math.abs(deltaKg) * 7700) / effectiveTotalDeficit / 30)
            : targetMonthsRaw;
        activity_bridge = {
          needed_extra_kcal,
          suggested_steps_min,
          suggested_steps_max,
          suggested_workouts_per_week: 3,
          projected_months,
          text: `Чтобы приблизиться к сроку ${projected_months} мес. без урезания еды, добавь ~${needed_extra_kcal} ккал/день движением: подними шаги до ${formatRuInt(suggested_steps_min)}–${formatRuInt(suggested_steps_max)} и держи 3 тренировки в неделю.`,
        };
      }
      if (desiredDeficit > appliedDeficit + 80) {
        realistic_months =
          appliedDeficit >= 150
            ? round1((Math.abs(deltaKg) * 7700) / appliedDeficit / 30)
            : null;
        pace_warning = realistic_months
          ? `Выбранный срок слишком резкий: для безопасного темпа ограничили дефицит до ${appliedDeficit} ккал/день, комфортный срок около ${realistic_months} мес.`
          : `Сейчас безопасный дефицит ограничен ради восстановления: не торопись со снижением веса.`;
      }
    } else if (deltaKg > 0.2) {
      const desiredSurplus = rawDailyDelta;
      const clampedSurplus = clamp(desiredSurplus, 150, maxSurplus);
      target = Math.round((maintenance + clampedSurplus) / 10) * 10;
      if (desiredSurplus > clampedSurplus + 80) {
        realistic_months = round1((deltaKg * 7700) / clampedSurplus / 30);
        pace_warning = `Темп набора слишком быстрый: ограничили профицит до +${clampedSurplus} ккал/день, комфортный срок около ${realistic_months} мес.`;
      }
    } else {
      target = maintenance;
    }
  } else {
    if (effectiveGoalMode === "lose") {
      if (isFlare) {
        target = maintenance;
      } else if (hasIron) {
        const safeIronDeficit = Math.min(350, Math.round((maintenance * 0.14) / 10) * 10);
        target = Math.max(minSafeKcal, maintenance - safeIronDeficit);
      } else {
        target = Math.max(minSafeKcal, Math.round((maintenance * 0.82) / 10) * 10);
      }
    } else if (effectiveGoalMode === "gain") {
      target = Math.round((maintenance * 1.1) / 10) * 10;
    }
  }

  if (isFlare && (effectiveGoalMode === "lose" || (targetWeightRaw != null && targetWeightRaw < weight - 0.2))) {
    health_adjustments.push("Фаза обострения: дефицит смягчён или поставлен на паузу ради восстановления.");
  }
  if (hasIron) {
    health_adjustments.push("Низкий ферритин: дефицит ограничен до ~350–380 ккал/день, белок сохранён для восстановления запасов железа.");
  }

  const daily_delta_kcal = Math.round(target - maintenance);
  const weekly_rate_kg = round2((daily_delta_kcal * 7) / 7700);

  // Protein scaling: adjusted reference weight for weight loss toward lower target
  const isLosingToTarget = targetWeightRaw != null && targetWeightRaw < weight - 0.5;
  const proteinRefWeight = isLosingToTarget
    ? Math.min(weight, targetWeightRaw + (weight - targetWeightRaw) * 0.4)
    : weight;
  let proteinPerKg =
    effectiveGoalMode === "lose" || isLosingToTarget
      ? 1.55
      : effectiveGoalMode === "gain"
        ? 1.65
        : effectiveGoalMode === "health"
          ? 1.3
          : 1.35;
  if (input.medical_flags?.gentleGi && isFlare) {
    proteinPerKg = Math.min(proteinPerKg, 1.3);
  }
  if (hasIron) {
    proteinPerKg = Math.max(proteinPerKg, 1.45);
  }
  let protein_g = Math.round(clamp(proteinRefWeight * proteinPerKg, hasIron ? 80 : 65, hasIron ? 190 : 210));
  if (hasIron) {
    protein_g = Math.max(protein_g, Math.round(clamp(proteinRefWeight * 1.45, 80, 190)));
  }

  const fatShare = effectiveGoalMode === "health" ? 0.29 : 0.28;
  let fat_g = Math.round(clamp((target * fatShare) / 9, 45, 110));
  if (input.medical_flags?.fatNotZero) {
    fat_g = Math.max(fat_g, 48);
  }
  if (input.medical_flags?.gentleGi && isFlare) {
    fat_g = Math.min(fat_g, 60);
    health_adjustments.push("ЖКТ / желчный: умеренные жиры распределяй ровно по 4–5 небольшим приёмам пищи.");
  }

  const carbs_g = Math.round(Math.max(60, (target - protein_g * 4 - fat_g * 9) / 4));

  // Height-adjusted & health-adjusted water goal
  const idealRef = Math.max(50, (height - 100) * 0.95);
  const bmi = weight / Math.max(1, (height / 100) ** 2);
  const waterWeight = bmi > 28 && weight > idealRef ? idealRef + (weight - idealRef) * 0.55 : weight;
  const activityWaterBonus = input.activity_level === "active" ? 350 : input.activity_level === "moderate" ? 200 : 0;
  const heatOrBowelBonus = input.medical_flags?.heatSensitive || input.medical_flags?.noValsalva ? 200 : 0;
  const water_goal_ml = Math.round(clamp(waterWeight * 30 + activityWaterBonus + heatOrBowelBonus, 1500, 3200) / 50) * 50;
  if (heatOrBowelBonus > 0) {
    health_adjustments.push("Вода скорректирована с запасом (+200 мл) для комфортного самочувствия и охлаждения.");
  }
  if (input.medical_flags?.gentleGi || input.medical_flags?.postMealPause) {
    health_adjustments.push("Воду лучше пить тёплой небольшими глотками между приёмами пищи.");
  }

  const rateText =
    Math.abs(weekly_rate_kg) < 0.05
      ? "удержание веса"
      : `${weekly_rate_kg > 0 ? "+" : "−"}${Math.abs(weekly_rate_kg).toFixed(2)} кг/нед (${daily_delta_kcal > 0 ? "+" : "−"}${Math.abs(daily_delta_kcal)} ккал/день)`;
  const summary_text = `${target} ккал/день (${rateText}), белок ${protein_g} г, вода ${water_goal_ml} мл, шаги ${steps.min}–${steps.max}`;

  return {
    bmr: Math.round(bmr),
    maintenance_kcal: maintenance,
    kcal_target: target,
    protein_g,
    fat_g,
    carbs_g,
    water_goal_ml,
    recommended_steps_min: steps.min,
    recommended_steps_max: steps.max,
    daily_delta_kcal,
    weekly_rate_kg,
    realistic_months,
    pace_warning,
    summary_text,
    health_adjustments,
    activity_bridge,
  };
}

/** Energy density in kcal per 100 g. */
export function energyDensity(kcal: number, grams: number): number {
  if (!(grams > 0) || !Number.isFinite(kcal)) return 0;
  return Math.round((kcal / grams) * 100 * 10) / 10;
}

/** Protein density in grams of protein per 100 kcal. */
export function proteinDensity(proteinG: number, kcal: number): number {
  if (!(kcal > 0) || !Number.isFinite(proteinG)) return 0;
  return Math.round((proteinG / kcal) * 100 * 10) / 10;
}

/** 7-day rolling average of positive finite values (returns null if no data). */
export function rollingAvg7(values: Array<number | null | undefined>): number | null {
  const valid = values
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v > 0)
    .slice(-7);
  if (!valid.length) return null;
  const sum = valid.reduce((a, b) => a + b, 0);
  return Math.round((sum / valid.length) * 10) / 10;
}
