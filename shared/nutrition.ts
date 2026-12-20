import type { ActivityLevel, GoalMode, MealType, NutritionSource, Per100g, RecognitionItem, RecognitionTotals, Sex } from "./types";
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

/**
 * Mifflin-St Jeor daily calorie & macro target calculator.
 */
export function calculateMifflinTargets(input: {
  sex: Sex | null;
  age: number;
  height_cm: number;
  weight_kg: number;
  activity_level: ActivityLevel;
  goal_mode: GoalMode;
}): {
  bmr: number;
  maintenance_kcal: number;
  kcal_target: number;
  protein_g: number;
  fat_g: number;
  carbs_g: number;
  water_goal_ml: number;
} {
  const weight = clamp(Number(input.weight_kg) || 70, 35, 250);
  const height = clamp(Number(input.height_cm) || 170, 130, 225);
  const age = clamp(Number(input.age) || 35, 14, 95);
  const sexOffset = input.sex === "female" ? -161 : input.sex === "male" ? 5 : -78;
  const bmr = 10 * weight + 6.25 * height - 5 * age + sexOffset;
  const factor = ACTIVITY_FACTORS[input.activity_level] ?? 1.2;
  const maintenance = Math.round((bmr * factor) / 10) * 10;

  let target = maintenance;
  if (input.goal_mode === "lose") target = Math.max(input.sex === "female" ? 1250 : 1500, Math.round((maintenance * 0.82) / 10) * 10);
  else if (input.goal_mode === "gain") target = Math.round((maintenance * 1.1) / 10) * 10;

  // Protein: ~1.55 g/kg for loss, ~1.65 for gain, ~1.3 for health, ~1.35 otherwise
  const proteinPerKg =
    input.goal_mode === "lose" ? 1.55 : input.goal_mode === "gain" ? 1.65 : input.goal_mode === "health" ? 1.3 : 1.35;
  const protein_g = Math.round(clamp(weight * proteinPerKg, 65, 210));
  const fatShare = input.goal_mode === "health" ? 0.29 : 0.28;
  const fat_g = Math.round(clamp((target * fatShare) / 9, 45, 110));
  const carbs_g = Math.round(Math.max(60, (target - protein_g * 4 - fat_g * 9) / 4));
  const water_goal_ml = Math.round(clamp(weight * 30, 1500, 3500) / 50) * 50;

  return {
    bmr: Math.round(bmr),
    maintenance_kcal: maintenance,
    kcal_target: target,
    protein_g,
    fat_g,
    carbs_g,
    water_goal_ml,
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
