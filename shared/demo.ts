import { applyVariantProfile, catalogItemFromRef, createOilItem, findFoods, FOODS, parseQuantity } from "./foods";
import { atwaterKcal, roundTotals, sumItems } from "./nutrition";
import { emptyRecognition, parseRecognition, reconcileWithCatalog, rescaleRecognitionItem } from "./recognition";
import type { MedicalMarker, RecognitionItem, RecognitionResult } from "./types";

function makeItem(
  name: string,
  grams: number,
  protein100: number,
  fat100: number,
  carbs100: number,
  confidence: number,
  notes: string,
): RecognitionItem {
  const kcal100 = atwaterKcal(protein100, fat100, carbs100, 0);
  const f = grams / 100;
  const p = Math.round(protein100 * f * 10) / 10;
  const fat = Math.round(fat100 * f * 10) / 10;
  const c = Math.round(carbs100 * f * 10) / 10;
  return reconcileWithCatalog({
    name,
    grams,
    kcal: atwaterKcal(p, fat, c, 0),
    protein_g: p,
    fat_g: fat,
    carbs_g: c,
    fiber_g: 0,
    per_100g: { kcal: kcal100, protein_g: protein100, fat_g: fat100, carbs_g: carbs100, fiber_g: 0 },
    source: "estimated" as const,
    kcal_warning: false,
    confidence,
    notes,
  });
}

export function demoRecognizeText(text: string): RecognitionResult {
  const clean = text.trim();
  const lower = clean.toLowerCase();
  const chunks = clean
    .split(/(?:\s+и\s+|,|;|\+)/i)
    .map((part) => part.trim())
    .filter(Boolean);

  const items: RecognitionItem[] = [];
  for (const chunk of chunks.length ? chunks : [clean]) {
    const matched = findFoods(chunk);
    const qty = parseQuantity(chunk);
    if (!matched.length) continue;
    const food = matched[0];
    let grams = food.grams;
    if (qty.grams != null && qty.grams > 0) grams = qty.grams;
    else if (qty.count != null && qty.count > 0) {
      grams = food.pieceGrams ? food.pieceGrams * qty.count : food.grams * qty.count;
    }
    items.push(catalogItemFromRef(food, grams, food.name));
  }

  if (lower.includes("маслом") && !lower.includes("без масла")) {
    items.push(createOilItem(lower.includes("½") || lower.includes("пол") ? 0.5 : 1));
  }

  if (!items.length) {
    items.push(
      makeItem(
        clean.slice(0, 60) || "Домашнее блюдо",
        220,
        9.0,
        6.0,
        15.0,
        0.55,
        "Демо-оценка: уточни граммы и состав.",
      ),
    );
  }

  return parseRecognition(
    {
      image_type: "plate",
      items,
      total: roundTotals(sumItems(items)),
      meal_guess: clean || "Приём пищи",
      needs_clarification: items.some((i) => i.confidence < 0.7),
      clarification_question: items.some((i) => i.confidence < 0.7) ? "Уточни вес порции и наличие масла." : "",
      notes: "Локальный режим: проверь граммовку и жирность перед сохранением.",
    },
    "estimated",
    { userComment: clean, userSpecifiedGrams: true },
  );
}

export function demoRecognizePhoto(comment = ""): RecognitionResult {
  const lower = comment.toLowerCase();
  if (comment.trim()) {
    const fromComment = demoRecognizeText(comment);
    return {
      ...fromComment,
      image_type: "plate",
      notes: "Локальный режим по комментарию к фото. Проверь вес и жирность.",
    };
  }

  const items: RecognitionItem[] = [
    catalogItemFromRef(FOODS.find((f) => f.key === "egg")!, 130, "Яйца куриные (3 мелких, омлет)"),
    catalogItemFromRef(FOODS.find((f) => f.key === "pork_lean")!, 20, "Свиной карбонад (постный)"),
    catalogItemFromRef(FOODS.find((f) => f.key === "mozzarella")!, 10, "Сыр моцарелла (тёртый)"),
    catalogItemFromRef(FOODS.find((f) => f.key === "tea_plain")!, 250, "Чёрный чай без сахара"),
  ];
  if (lower.includes("маслом") && !lower.includes("без масла")) {
    items.push(createOilItem(0.5));
  }

  return emptyRecognition({
    image_type: "plate",
    items,
    total: roundTotals(sumItems(items)),
    meal_guess: "Омлет с карбонадом, сыром и чёрным чаем",
    needs_clarification: true,
    clarification_question: "Жарили на сухой сковороде или с маслом?",
    clarification_questions: [
      "Жарили на сухой сковороде или с маслом?",
      "Сыр и мясо — тонкий слой или побольше?",
    ],
    notes: "Тестовый режим: проверь вес и при необходимости поправь позиции.",
  });
}

function extractGramsFor(lower: string, nounPattern: string): number | null {
  // Supports both "сыра всего 10 г" and "10 г сыра"
  const after = lower.match(new RegExp(`(?:${nounPattern})[^0-9]{0,20}(\\d+(?:[.,]\\d+)?)\\s*(?:г|гр|грамм)`));
  if (after) return Number(after[1].replace(",", "."));
  const before = lower.match(new RegExp(`(\\d+(?:[.,]\\d+)?)\\s*(?:г|гр|грамм)\\s*(?:${nounPattern})`));
  if (before) return Number(before[1].replace(",", "."));
  return null;
}

function extractCountFor(lower: string, nounPattern: string): number | null {
  const after = lower.match(new RegExp(`(?:${nounPattern})[^0-9]{0,14}(\\d+)\\s*шт`));
  if (after) return Number(after[1]);
  const before = lower.match(new RegExp(`(\\d+)\\s*(?:шт\\s*)?(?:${nounPattern})`));
  if (before) return Number(before[1]);
  return null;
}

/** Fast local correction engine when running without an AI key. */
export function demoRecalcItems(currentItems: RecognitionItem[], correction: string): RecognitionResult {
  const lower = correction.toLowerCase();
  let items = currentItems.map((it) => ({ ...it }));

  // Oil removal / addition
  if (/(?:без|убер|убра|удал|не\s+было)\s*масл/.test(lower) || /масл[ао]?\s*нет/.test(lower)) {
    items = items.filter((it) => !/масло/i.test(it.name));
  } else if (/\+?\s*(?:½|0[.,]5|пол)\s*(?:ч\.?\s*л\.?|чайной\s+ложки)\s*масл|с\s+маслом\s*(?:½|пол)/.test(lower)) {
    items = items.filter((it) => !/масло/i.test(it.name));
    items.push(createOilItem(0.5));
  } else if (/\+?\s*1\s*ч\.?\s*л\.?\s*масл|с\s+маслом\s*1/.test(lower)) {
    items = items.filter((it) => !/масло/i.test(it.name));
    items.push(createOilItem(1));
  }

  // Eaten fraction (male & female verb forms)
  if (/съела?\s+половин|полпорции|половину|50\s*%/.test(lower)) {
    items = items.map((it) => rescaleRecognitionItem(it, it.grams * 0.5));
  } else if (/25\s*%|четверт/.test(lower)) {
    items = items.map((it) => rescaleRecognitionItem(it, it.grams * 0.25));
  } else if (/75\s*%/.test(lower)) {
    items = items.map((it) => rescaleRecognitionItem(it, it.grams * 0.75));
  }

  // Explicit item removals (male & female forms, safe cheese matching)
  if (/(?:убер|убра|оставила?|не\s+ела?|не\s+пила?|удал)/.test(lower)) {
    if (/сметан/.test(lower)) items = items.filter((it) => !/сметан/i.test(it.name));
    if (/чай/.test(lower)) items = items.filter((it) => !/чай/i.test(it.name));
    if (/сыр(?!о[йеаюы]|ок|оп)|моцарелл/.test(lower)) items = items.filter((it) => !/сыр|моцарелл/i.test(it.name));
    if (/масл/.test(lower)) items = items.filter((it) => !/масло/i.test(it.name));
  }

  // Check NEGATION ("нежирная", "не жирная", "менее жирная", "без жира", "постная") BEFORE "жирн"!
  const isLeanRequest = /без\s+жир|постн|не\s*жирн|менее\s+жирн|обезжир/.test(lower);
  const isFattyRequest = !isLeanRequest && /жирн/.test(lower);
  const isMeatTarget = (name: string) =>
    !/яйц|омлет/i.test(name) && /свин|ветчин|мяс|карбонад|куриц|курин|грудк/i.test(name);
  if (isLeanRequest) {
    items = items.map((it) => (isMeatTarget(it.name) ? applyVariantProfile(it, "lean") : it));
  } else if (isFattyRequest) {
    items = items.map((it) => (isMeatTarget(it.name) ? applyVariantProfile(it, "fatty") : it));
  }

  // Gram overrides (both word orders)
  const cheeseG = extractGramsFor(lower, "сыр[а-яё]*|моцарелл[а-яё]*");
  if (cheeseG != null) {
    items = items.map((it) => (/сыр|моцарелл/i.test(it.name) ? rescaleRecognitionItem(it, cheeseG) : it));
  }
  const porkG = extractGramsFor(lower, "свинин[а-яё]*|карбонад[а-яё]*|ветчин[а-яё]*");
  if (porkG != null) {
    items = items.map((it) => (/свин|карбонад|ветчин/i.test(it.name) ? rescaleRecognitionItem(it, porkG) : it));
  }
  const poultryG = extractGramsFor(lower, "куриц[а-яё]*|курин[а-яё]*|грудк[а-яё]*|индейк[а-яё]*");
  if (poultryG != null) {
    items = items.map((it) => (/куриц|курин|грудк|индейк/i.test(it.name) ? rescaleRecognitionItem(it, poultryG) : it));
  }
  const beefFishG = extractGramsFor(lower, "говядин[а-яё]*|рыб[а-яё]*|лосос[а-яё]*|сёмг[а-яё]*|семг[а-яё]*");
  if (beefFishG != null) {
    items = items.map((it) => (/говядин|рыб|лосос|сёмг|семг/i.test(it.name) ? rescaleRecognitionItem(it, beefFishG) : it));
  }

  // Piece count overrides (both word orders)
  const crispCnt = extractCountFor(lower, "хлеб[ец][а-яё]*");
  if (crispCnt != null) {
    items = items.map((it) => (/хлеб[ец]/i.test(it.name) ? rescaleRecognitionItem(it, crispCnt * 7.5) : it));
  }
  const chocoCnt = extractCountFor(lower, "choco[\\s-]?pie|чоко[\\s-]?па[яй]");
  if (chocoCnt != null) {
    items = items.map((it) => (/choco|чоко/i.test(it.name) ? rescaleRecognitionItem(it, chocoCnt * 30) : it));
  }

  // Cottage cheese fat %
  const cottagePct = lower.match(/творог[^0-9]{0,12}(0|1[.,]5|5|9)\s*%/);
  if (cottagePct) {
    const pct = cottagePct[1].replace(",", ".");
    items = items.map((it) => (/творог/i.test(it.name) ? applyVariantProfile(it, pct) : it));
  }

  const finalItems = items.map((it) =>
    reconcileWithCatalog(it, { userSpecifiedGrams: true, userComment: correction }),
  );
  return emptyRecognition({
    image_type: "plate",
    items: finalItems,
    total: roundTotals(sumItems(finalItems)),
    notes: "Правка применена локально. Проверь итоговые значения.",
  });
}

export function demoMedicalParse(today: string): { measured_at: string; markers: MedicalMarker[] } {
  return {
    measured_at: today,
    markers: [
      { name: "Ферритин", value: "38", unit: "мкг/л", measured_at: today, reference_range: "15–150", status: "normal" },
      { name: "Витамин D (25-OH)", value: "24", unit: "нг/мл", measured_at: today, reference_range: "30–100", status: "low" },
      { name: "Глюкоза натощак", value: "5,1", unit: "ммоль/л", measured_at: today, reference_range: "3,9–6,1", status: "normal" },
    ],
  };
}
