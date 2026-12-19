import type { RecognitionItem, RecognitionTotals } from "./types";

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function round0(n: number): number {
  return Math.round(n);
}

export function emptyTotals(): RecognitionTotals {
  return { kcal: 0, protein_g: 0, fat_g: 0, carbs_g: 0 };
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

export function scaleItem<T extends { grams: number; kcal: number; protein_g: number; fat_g: number; carbs_g: number }>(
  item: T,
  nextGrams: number,
): T {
  const grams = Math.max(0, nextGrams);
  if (!item.grams || item.grams <= 0) {
    return { ...item, grams };
  }
  const factor = grams / item.grams;
  return {
    ...item,
    grams: round1(grams),
    kcal: round0(item.kcal * factor),
    protein_g: round1(item.protein_g * factor),
    fat_g: round1(item.fat_g * factor),
    carbs_g: round1(item.carbs_g * factor),
  };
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
