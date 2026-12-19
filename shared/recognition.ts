import {
  applyCaloriePolicy,
  capitalizeDishName,
  derivePer100g,
  emptyTotals,
  normalizePer100g,
  portionFromPer100g,
  round1,
  round2,
  roundTotals,
  sumItems,
} from "./nutrition";
import {
  IMAGE_TYPES,
  type ImageType,
  type NutritionSource,
  type Per100g,
  type RecognitionItem,
  type RecognitionResult,
} from "./types";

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

function asSource(value: unknown, fallback: NutritionSource): NutritionSource {
  const raw = asString(value).toLowerCase();
  if (raw === "label" || raw === "этикетка") return "label";
  if (raw === "estimated" || raw === "оценка") return "estimated";
  return fallback;
}

export function parseImageType(value: unknown): ImageType | null {
  const raw = asString(value).toLowerCase().replace(/[\s-]+/g, "_");
  if (!raw) return null;
  const aliases: Record<string, ImageType> = {
    plate: "plate",
    dish: "plate",
    food: "plate",
    блюдо: "plate",
    тарелка: "plate",
    nutrition_label: "nutrition_label",
    label: "nutrition_label",
    этикетка: "nutrition_label",
    packaging_front: "packaging_front",
    packaging: "packaging_front",
    package: "packaging_front",
    упаковка: "packaging_front",
    receipt_or_screen: "receipt_or_screen",
    receipt: "receipt_or_screen",
    screen: "receipt_or_screen",
    menu: "receipt_or_screen",
    чек: "receipt_or_screen",
    unreadable: "unreadable",
    blurry: "unreadable",
    not_food: "not_food",
    notfood: "not_food",
  };
  if (aliases[raw]) return aliases[raw];
  return IMAGE_TYPES.includes(raw as ImageType) ? (raw as ImageType) : null;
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

function readPer100g(row: Record<string, unknown>, grams: number, portion: {
  kcal: number;
  protein_g: number;
  fat_g: number;
  carbs_g: number;
  fiber_g: number;
}): Per100g {
  const nested = row.per_100g ?? row.per100g ?? row.per100;
  if (nested && typeof nested === "object") {
    const parsed = normalizePer100g(nested);
    if (parsed.kcal || parsed.protein_g || parsed.fat_g || parsed.carbs_g || parsed.fiber_g) return parsed;
  }
  const flat: Per100g = {
    kcal: asNumber(row.kcal_100g ?? row.kcal100, NaN),
    protein_g: asNumber(row.protein_100g ?? row.protein100, NaN),
    fat_g: asNumber(row.fat_100g ?? row.fat100, NaN),
    carbs_g: asNumber(row.carbs_100g ?? row.carbs100, NaN),
    fiber_g: asNumber(row.fiber_100g ?? row.fiber100, NaN),
  };
  if ([flat.kcal, flat.protein_g, flat.fat_g, flat.carbs_g].some((n) => Number.isFinite(n) && n > 0)) {
    return {
      kcal: Number.isFinite(flat.kcal) ? Math.max(0, flat.kcal) : 0,
      protein_g: Number.isFinite(flat.protein_g) ? Math.max(0, flat.protein_g) : 0,
      fat_g: Number.isFinite(flat.fat_g) ? Math.max(0, flat.fat_g) : 0,
      carbs_g: Number.isFinite(flat.carbs_g) ? Math.max(0, flat.carbs_g) : 0,
      fiber_g: Number.isFinite(flat.fiber_g) ? Math.max(0, flat.fiber_g) : portion.fiber_g && grams ? round2((portion.fiber_g * 100) / grams) : 0,
    };
  }
  return derivePer100g({ grams: grams || 100, ...portion });
}

export function normalizeItem(input: unknown, defaultSource: NutritionSource = "estimated"): RecognitionItem | null {
  if (!input || typeof input !== "object") return null;
  const row = input as Record<string, unknown>;
  const name = capitalizeDishName(asString(row.name));
  if (!name) return null;
  const grams = Math.max(0, asNumber(row.grams ?? row.weight_g ?? row.weight));
  const fiberPortion = Math.max(0, asNumber(row.fiber_g ?? row.fiber));
  const portionGuess = {
    kcal: Math.max(0, asNumber(row.kcal)),
    protein_g: Math.max(0, asNumber(row.protein_g)),
    fat_g: Math.max(0, asNumber(row.fat_g)),
    carbs_g: Math.max(0, asNumber(row.carbs_g)),
    fiber_g: fiberPortion,
  };
  const per = readPer100g(row, grams, portionGuess);
  if (!per.fiber_g && fiberPortion && grams > 0) {
    per.fiber_g = round2((fiberPortion * 100) / grams);
  }
  const weight = grams > 0 ? grams : 100;
  const portion = portionFromPer100g(per, weight);
  const source = asSource(row.source, defaultSource);
  const modelKcal = portionGuess.kcal > 0 ? portionGuess.kcal : portion.kcal;
  const policy = applyCaloriePolicy({
    source,
    kcal: source === "label" ? (portionGuess.kcal > 0 ? portionGuess.kcal : portion.kcal) : modelKcal,
    protein_g: portion.protein_g || portionGuess.protein_g,
    fat_g: portion.fat_g || portionGuess.fat_g,
    carbs_g: portion.carbs_g || portionGuess.carbs_g,
    fiber_g: portion.fiber_g || portionGuess.fiber_g,
  });
  const protein_g = portion.protein_g || round1(portionGuess.protein_g);
  const fat_g = portion.fat_g || round1(portionGuess.fat_g);
  const carbs_g = portion.carbs_g || round1(portionGuess.carbs_g);
  const fiber_g = portion.fiber_g || round1(portionGuess.fiber_g);
  let nextPer = { ...per };
  if (source === "label") {
    if (portionGuess.kcal > 0 && weight > 0) nextPer.kcal = round2((portionGuess.kcal * 100) / weight);
    else if (portion.kcal > 0 && weight > 0) nextPer.kcal = round2((portion.kcal * 100) / weight);
  } else if (weight > 0) {
    nextPer.kcal = round2((policy.kcal * 100) / weight);
  }
  if (!nextPer.protein_g && protein_g && weight) nextPer.protein_g = round2((protein_g * 100) / weight);
  if (!nextPer.fat_g && fat_g && weight) nextPer.fat_g = round2((fat_g * 100) / weight);
  if (!nextPer.carbs_g && carbs_g && weight) nextPer.carbs_g = round2((carbs_g * 100) / weight);
  if (!nextPer.fiber_g && fiber_g && weight) nextPer.fiber_g = round2((fiber_g * 100) / weight);

  let confidence = asNumber(row.confidence, 0.5);
  if (confidence > 1 && confidence <= 100) confidence = confidence / 100;
  confidence = Math.min(1, Math.max(0, confidence));
  return {
    name,
    grams: round1(weight),
    kcal: policy.kcal,
    protein_g,
    fat_g,
    carbs_g,
    fiber_g,
    per_100g: nextPer,
    source,
    kcal_warning: policy.kcal_warning,
    confidence: Math.round(confidence * 100) / 100,
    notes: asString(row.notes),
  };
}

export function parseRecognition(raw: unknown, defaultSource: NutritionSource = "estimated"): RecognitionResult {
  const data = typeof raw === "string" ? extractJsonObject(raw) : raw;
  if (!data || typeof data !== "object") {
    throw new Error("invalid_recognition");
  }
  const obj = data as Record<string, unknown>;
  const image_type = parseImageType(obj.image_type ?? obj.imageType ?? obj.type);
  const sourceDefault: NutritionSource = image_type === "nutrition_label" ? "label" : defaultSource;
  const itemsRaw = Array.isArray(obj.items) ? obj.items : [];
  const items = itemsRaw
    .map((item) => normalizeItem(item, sourceDefault))
    .filter((item): item is RecognitionItem => item !== null);
  const totals = roundTotals(sumItems(items));
  return {
    items,
    total: totals,
    meal_guess: asString(obj.meal_guess),
    needs_clarification: asBool(obj.needs_clarification),
    clarification_question: asString(obj.clarification_question),
    notes: asString(obj.notes),
    image_type,
    reject: asBool(obj.reject),
    reject_message: asString(obj.reject_message),
  };
}

export function recognitionLooksValid(result: RecognitionResult): boolean {
  if (!Array.isArray(result.items)) return false;
  if (result.reject) return true;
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

export function emptyRecognition(partial: Partial<RecognitionResult> = {}): RecognitionResult {
  return {
    items: [],
    total: emptyTotals(),
    meal_guess: "",
    needs_clarification: false,
    clarification_question: "",
    notes: "",
    image_type: null,
    reject: false,
    reject_message: "",
    ...partial,
  };
}

export function rescaleRecognitionItem(item: RecognitionItem, nextGrams: number): RecognitionItem {
  const grams = Math.max(0, nextGrams);
  const portion = portionFromPer100g(item.per_100g, grams);
  const policy = applyCaloriePolicy({
    source: item.source,
    kcal: portion.kcal,
    protein_g: portion.protein_g,
    fat_g: portion.fat_g,
    carbs_g: portion.carbs_g,
    fiber_g: portion.fiber_g,
  });
  return {
    ...item,
    grams: portion.grams,
    kcal: policy.kcal,
    protein_g: portion.protein_g,
    fat_g: portion.fat_g,
    carbs_g: portion.carbs_g,
    fiber_g: portion.fiber_g,
    kcal_warning: policy.kcal_warning,
  };
}
