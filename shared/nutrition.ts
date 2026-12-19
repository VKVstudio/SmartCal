import type { NutritionSource, Per100g, RecognitionItem, RecognitionTotals } from "./types";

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

/** Fiber-aware Atwater: 4P + 9F + 4·max(0, C−fiber) + 2·fiber. */
export function atwaterKcal(protein_g: number, fat_g: number, carbs_g: number, fiber_g = 0): number {
  const p = Math.max(0, Number(protein_g) || 0);
  const f = Math.max(0, Number(fat_g) || 0);
  const c = Math.max(0, Number(carbs_g) || 0);
  const fiber = Math.max(0, Number(fiber_g) || 0);
  return Math.round(4 * p + 9 * f + 4 * Math.max(0, c - fiber) + 2 * fiber);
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
  const kcal_calc = atwaterKcal(protein_g, fat_g, carbs_g, fiber);
  const model = Math.max(0, round0(Number(input.kcal) || 0));

  if (input.source === "label") {
    const { ratio } = kcalDiscrepancy(model, kcal_calc);
    return { kcal: model, kcal_warning: ratio > 0.2, kcal_calc };
  }

  if (carbs_g === 0 && fiber === 0) {
    return { kcal: kcal_calc, kcal_warning: false, kcal_calc };
  }

  const { abs, ratio } = kcalDiscrepancy(model, kcal_calc);
  if (ratio > 0.1 && abs > 10) {
    return { kcal: kcal_calc, kcal_warning: false, kcal_calc };
  }
  return { kcal: model || kcal_calc, kcal_warning: false, kcal_calc };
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
  const source: NutritionSource = item.source === "label" ? "label" : "estimated";
  const per = resolvePer100g(item);
  const portion = portionFromPer100g(per, nextGrams);
  const policy = applyCaloriePolicy({
    source,
    kcal: source === "label" ? portion.kcal : portion.kcal,
    protein_g: portion.protein_g,
    fat_g: portion.fat_g,
    carbs_g: portion.carbs_g,
    fiber_g: portion.fiber_g,
  });
  const nextPer = { ...per };
  if (source === "estimated" && policy.kcal !== portion.kcal && portion.grams > 0) {
    nextPer.kcal = round2((policy.kcal * 100) / portion.grams);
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
  const trimmed = name.trim().replace(/\s+/g, " ");
  if (!trimmed) return trimmed;
  return trimmed.charAt(0).toLocaleUpperCase("ru-RU") + trimmed.slice(1);
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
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
