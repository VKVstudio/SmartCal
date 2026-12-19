import { findFoods, parseQuantity, type FoodRef } from "./foods";
import { round0, round1, roundTotals, sumItems } from "./nutrition";
import type { RecognitionItem, RecognitionResult } from "./types";

function itemFromFood(food: FoodRef, grams: number, notes: string, confidence: number): RecognitionItem {
  const factor = grams / 100;
  return {
    name: food.name,
    grams: round1(grams),
    kcal: round0(food.kcal100 * factor),
    protein_g: round1(food.protein100 * factor),
    fat_g: round1(food.fat100 * factor),
    carbs_g: round1(food.carbs100 * factor),
    confidence,
    notes,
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
    items.push({
      name: text.slice(0, 80),
      grams: 250,
      kcal: 280,
      protein_g: 12,
      fat_g: 10,
      carbs_g: 32,
      confidence: 0.35,
      notes: "Демо-режим: блюдо не найдено в локальном словаре, взята средняя порция",
    });
  }

  return {
    items,
    total: roundTotals(sumItems(items)),
    meal_guess: items.map((i) => i.name).join(", ") || "Не удалось разобрать",
    needs_clarification: items.some((i) => i.confidence < 0.5),
    clarification_question: items.some((i) => i.confidence < 0.5) ? "Уточни блюдо и примерный вес порции." : "",
    notes: "Демо-режим: OpenRouter ключ не задан, использован локальный разбор.",
  };
}

export function demoRecognizePhoto(comment: string): RecognitionResult {
  if (comment.trim()) {
    const parsed = demoRecognizeText(comment);
    return {
      ...parsed,
      notes: "Демо-режим: фото не анализировалось моделью, разбор по комментарию.",
    };
  }
  const sample = demoRecognizeText("борщ, два куска хлеба и сметана");
  return {
    ...sample,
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
