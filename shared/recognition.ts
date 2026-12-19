import { round0, round1, roundTotals, sumItems } from "./nutrition";
import type { RecognitionItem, RecognitionResult } from "./types";

function asNumber(value: unknown, fallback = 0): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value.replace(",", ".")) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value.trim() : fallback;
}

function asBool(value: unknown): boolean {
  return value === true || value === "true" || value === 1;
}

export function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error("invalid_json");
  }
}

export function normalizeItem(input: unknown): RecognitionItem | null {
  if (!input || typeof input !== "object") return null;
  const row = input as Record<string, unknown>;
  const name = asString(row.name);
  if (!name) return null;
  const grams = Math.max(0, asNumber(row.grams));
  const kcal = Math.max(0, asNumber(row.kcal));
  const protein_g = Math.max(0, asNumber(row.protein_g));
  const fat_g = Math.max(0, asNumber(row.fat_g));
  const carbs_g = Math.max(0, asNumber(row.carbs_g));
  let confidence = asNumber(row.confidence, 0.5);
  if (confidence > 1 && confidence <= 100) confidence = confidence / 100;
  confidence = Math.min(1, Math.max(0, confidence));
  return {
    name,
    grams: round1(grams),
    kcal: round0(kcal),
    protein_g: round1(protein_g),
    fat_g: round1(fat_g),
    carbs_g: round1(carbs_g),
    confidence: Math.round(confidence * 100) / 100,
    notes: asString(row.notes),
  };
}

export function parseRecognition(raw: unknown): RecognitionResult {
  const data = typeof raw === "string" ? extractJsonObject(raw) : raw;
  if (!data || typeof data !== "object") {
    throw new Error("invalid_recognition");
  }
  const obj = data as Record<string, unknown>;
  const itemsRaw = Array.isArray(obj.items) ? obj.items : [];
  const items = itemsRaw.map(normalizeItem).filter((item): item is RecognitionItem => item !== null);
  const totals = roundTotals(sumItems(items));
  return {
    items,
    total: totals,
    meal_guess: asString(obj.meal_guess),
    needs_clarification: asBool(obj.needs_clarification),
    clarification_question: asString(obj.clarification_question),
    notes: asString(obj.notes),
  };
}

export function recognitionLooksValid(result: RecognitionResult): boolean {
  if (!Array.isArray(result.items)) return false;
  return result.items.every(
    (item) =>
      item.name.length > 0 &&
      item.grams >= 0 &&
      item.kcal >= 0 &&
      item.protein_g >= 0 &&
      item.fat_g >= 0 &&
      item.carbs_g >= 0 &&
      item.confidence >= 0 &&
      item.confidence <= 1,
  );
}
