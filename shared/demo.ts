import { findFoods, parseQuantity, type FoodRef } from "./foods";
import { applyCaloriePolicy, derivePer100g, round0, round1, roundTotals, sumItems } from "./nutrition";
import type { RecognitionItem, RecognitionResult } from "./types";

function itemFromFood(food: FoodRef, grams: number, notes: string, confidence: number): RecognitionItem {
  const per_100g = {
    kcal: food.kcal100,
    protein_g: food.protein100,
    fat_g: food.fat100,
    carbs_g: food.carbs100,
    fiber_g: 0,
  };
  const factor = grams / 100;
  const protein_g = round1(food.protein100 * factor);
  const fat_g = round1(food.fat100 * factor);
  const carbs_g = round1(food.carbs100 * factor);
  const policy = applyCaloriePolicy({
    source: "estimated",
    kcal: round0(food.kcal100 * factor),
    protein_g,
    fat_g,
    carbs_g,
    fiber_g: 0,
  });
  return {
    name: food.name,
    grams: round1(grams),
    kcal: policy.kcal,
    protein_g,
    fat_g,
    carbs_g,
    fiber_g: 0,
    per_100g: { ...per_100g, kcal: grams ? round1((policy.kcal * 100) / grams) : per_100g.kcal },
    source: "estimated",
    kcal_warning: false,
    confidence,
    notes,
  };
}

function fallbackItem(text: string): RecognitionItem {
  const grams = 250;
  const protein_g = 12;
  const fat_g = 10;
  const carbs_g = 32;
  const policy = applyCaloriePolicy({
    source: "estimated",
    kcal: 280,
    protein_g,
    fat_g,
    carbs_g,
    fiber_g: 0,
  });
  return {
    name: text.slice(0, 80),
    grams,
    kcal: policy.kcal,
    protein_g,
    fat_g,
    carbs_g,
    fiber_g: 0,
    per_100g: derivePer100g({ grams, kcal: policy.kcal, protein_g, fat_g, carbs_g, fiber_g: 0 }),
    source: "estimated",
    kcal_warning: false,
    confidence: 0.35,
    notes: "Демо-режим: блюдо не найдено в локальном словаре, взята средняя порция",
  };
}

function splitClauses(text: string): string[] {
  return text
    .split(/,| и | плюс | \+ /i)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function demoRecognizeText(userText: string): RecognitionResult {
  const text = userText.trim();
  const clauses = splitClauses(text);
  const items: RecognitionItem[] = [];
  const used = new Set<string>();

  for (const clause of clauses.length ? clauses : [text]) {
    const foods = findFoods(clause);
    const qty = parseQuantity(clause);
    for (const food of foods) {
      if (used.has(food.name)) continue;
      used.add(food.name);
      let grams = food.grams;
      let notes = "Демо-оценка по типичной порции";
      if (qty.grams) {
        grams = qty.grams;
        notes = `Указано ${qty.grams} г`;
      } else if (qty.count && food.pieceGrams) {
        grams = qty.count * food.pieceGrams;
        notes = `${qty.count} × ${food.pieceGrams} г`;
      } else if (qty.count && qty.count !== 1) {
        grams = food.grams * qty.count;
        notes = `${qty.count} порции`;
      }
      items.push(itemFromFood(food, grams, notes, 0.62));
    }
  }

  if (!items.length && text) {
    items.push(fallbackItem(text));
  }

  return {
    items,
    total: roundTotals(sumItems(items)),
    meal_guess: items.map((i) => i.name).join(", ") || "Не удалось разобрать",
    needs_clarification: items.some((i) => i.confidence < 0.5),
    clarification_question: items.some((i) => i.confidence < 0.5) ? "Уточни блюдо и примерный вес порции." : "",
    notes: "Демо-режим: OpenRouter ключ не задан, использован локальный разбор.",
    image_type: null,
    reject: false,
    reject_message: "",
  };
}

export function demoRecognizePhoto(comment: string): RecognitionResult {
  if (comment.trim()) {
    const parsed = demoRecognizeText(comment);
    return {
      ...parsed,
      image_type: "plate",
      notes: "Демо-режим: фото не анализировалось моделью, разбор по комментарию.",
    };
  }
  const sample = demoRecognizeText("борщ, два куска хлеба и сметана");
  return {
    ...sample,
    image_type: "plate",
    meal_guess: "Демо-тарелка: борщ с хлебом",
    notes: "Демо-режим: ключ OpenRouter не задан. Показан пример разбора, поправьте блюда и граммы перед сохранением.",
    needs_clarification: true,
    clarification_question: "Это действительно борщ, или на фото другое блюдо?",
  };
}

export function demoAdvice(input: {
  remainingKcal: number;
  remainingProtein: number;
  holidayMode: boolean;
}): string {
  if (input.holidayMode) {
    return "Сегодня праздничный режим. Записывай всё, что ешь, без упрёков — завтра вернёмся к обычной норме.";
  }
  const kcal = Math.round(input.remainingKcal);
  const protein = Math.round(input.remainingProtein);
  if (kcal <= 0 && protein <= 0) {
    return "Норма на сегодня уже закрыта. Если голоден, лучше вода или овощи и спокойно закончить день.";
  }
  if (protein > 20) {
    return `До нормы осталось около ${Math.max(kcal, 0)} ккал и ${protein} г белка. Хорошо подойдут творог, яйца или куриная грудка.`;
  }
  return `До нормы осталось около ${Math.max(kcal, 0)} ккал. Можно добрать обычный ужин и не забывать записывать перекусы.`;
}
