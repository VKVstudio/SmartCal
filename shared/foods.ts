export interface FoodRef {
  keys: string[];
  name: string;
  grams: number;
  kcal100: number;
  protein100: number;
  fat100: number;
  carbs100: number;
  unit?: "piece" | "portion";
  pieceGrams?: number;
}

export const FOODS: FoodRef[] = [
  { keys: ["борщ", "борща"], name: "Борщ", grams: 350, kcal100: 50, protein100: 2.6, fat100: 2.0, carbs100: 5.1 },
  { keys: ["щи"], name: "Щи", grams: 350, kcal100: 45, protein100: 2.2, fat100: 1.8, carbs100: 4.8 },
  { keys: ["окрошк"], name: "Окрошка", grams: 350, kcal100: 55, protein100: 3.0, fat100: 2.2, carbs100: 5.5 },
  { keys: ["хаш"], name: "Хаш", grams: 400, kcal100: 90, protein100: 8.5, fat100: 5.5, carbs100: 1.0 },
  { keys: ["харчо"], name: "Харчо", grams: 350, kcal100: 70, protein100: 4.5, fat100: 3.5, carbs100: 5.0 },
  { keys: ["хинкал"], name: "Хинкали", grams: 80, kcal100: 220, protein100: 10, fat100: 9, carbs100: 24, unit: "piece", pieceGrams: 80 },
  { keys: ["долм", "толм"], name: "Долма", grams: 40, kcal100: 145, protein100: 7, fat100: 8, carbs100: 11, unit: "piece", pieceGrams: 40 },
  { keys: ["лаваш"], name: "Лаваш", grams: 50, kcal100: 275, protein100: 9, fat100: 1.2, carbs100: 56, unit: "piece", pieceGrams: 50 },
  { keys: ["пельмен"], name: "Пельмени", grams: 250, kcal100: 250, protein100: 11, fat100: 12, carbs100: 24 },
  { keys: ["гречк"], name: "Гречка", grams: 200, kcal100: 110, protein100: 4.2, fat100: 1.1, carbs100: 21 },
  { keys: ["котлет"], name: "Котлета", grams: 100, kcal100: 220, protein100: 14, fat100: 16, carbs100: 8, unit: "piece", pieceGrams: 100 },
  { keys: ["шаурм", "шаверм"], name: "Шаурма", grams: 300, kcal100: 210, protein100: 11, fat100: 10, carbs100: 20 },
  { keys: ["плов"], name: "Плов", grams: 300, kcal100: 160, protein100: 6, fat100: 7, carbs100: 20 },
  { keys: ["шашлык"], name: "Шашлык", grams: 200, kcal100: 230, protein100: 20, fat100: 16, carbs100: 1 },
  { keys: ["хачапур"], name: "Хачапури", grams: 250, kcal100: 270, protein100: 10, fat100: 14, carbs100: 26 },
  { keys: ["хлеб"], name: "Хлеб", grams: 30, kcal100: 220, protein100: 7, fat100: 1.5, carbs100: 45, unit: "piece", pieceGrams: 30 },
  { keys: ["творог"], name: "Творог", grams: 200, kcal100: 120, protein100: 16, fat100: 5, carbs100: 3 },
  { keys: ["яйц", "яичниц"], name: "Яйца", grams: 60, kcal100: 155, protein100: 13, fat100: 11, carbs100: 1.1, unit: "piece", pieceGrams: 60 },
  { keys: ["куриц", "грудк"], name: "Куриная грудка", grams: 150, kcal100: 165, protein100: 31, fat100: 3.6, carbs100: 0 },
  { keys: ["рис"], name: "Рис", grams: 200, kcal100: 130, protein100: 2.7, fat100: 0.3, carbs100: 28 },
  { keys: ["макарон", "паст"], name: "Макароны", grams: 220, kcal100: 150, protein100: 5.5, fat100: 1, carbs100: 30 },
  { keys: ["салат"], name: "Салат овощной", grams: 200, kcal100: 70, protein100: 1.5, fat100: 5, carbs100: 5 },
  { keys: ["сметан"], name: "Сметана", grams: 30, kcal100: 200, protein100: 2.5, fat100: 20, carbs100: 3.5 },
  { keys: ["сыр"], name: "Сыр", grams: 40, kcal100: 350, protein100: 25, fat100: 27, carbs100: 0 },
  { keys: ["кефир"], name: "Кефир", grams: 250, kcal100: 50, protein100: 3, fat100: 2.5, carbs100: 4 },
  { keys: ["молок"], name: "Молоко", grams: 250, kcal100: 52, protein100: 2.9, fat100: 2.5, carbs100: 4.7 },
  { keys: ["кофе"], name: "Кофе с молоком", grams: 200, kcal100: 30, protein100: 1.5, fat100: 1.2, carbs100: 3 },
  { keys: ["чай"], name: "Чай", grams: 250, kcal100: 2, protein100: 0, fat100: 0, carbs100: 0.4 },
  { keys: ["банан"], name: "Банан", grams: 120, kcal100: 89, protein100: 1.1, fat100: 0.3, carbs100: 23, unit: "piece", pieceGrams: 120 },
  { keys: ["яблок"], name: "Яблоко", grams: 150, kcal100: 52, protein100: 0.3, fat100: 0.2, carbs100: 14, unit: "piece", pieceGrams: 150 },
  { keys: ["овсян"], name: "Овсянка", grams: 250, kcal100: 90, protein100: 3.2, fat100: 1.8, carbs100: 15 },
  { keys: ["бутерброд"], name: "Бутерброд", grams: 80, kcal100: 250, protein100: 9, fat100: 10, carbs100: 28, unit: "piece", pieceGrams: 80 },
  { keys: ["суп"], name: "Суп", grams: 350, kcal100: 45, protein100: 2.5, fat100: 1.8, carbs100: 5 },
  { keys: ["картош", "пюре"], name: "Картофель", grams: 200, kcal100: 85, protein100: 2, fat100: 0.4, carbs100: 18 },
  { keys: ["рыб"], name: "Рыба", grams: 150, kcal100: 140, protein100: 20, fat100: 6, carbs100: 0 },
  { keys: ["йогурт"], name: "Йогурт", grams: 150, kcal100: 70, protein100: 4, fat100: 2.5, carbs100: 8 },
];

const NUMBER_WORDS: Record<string, number> = {
  один: 1, одна: 1, одно: 1, одну: 1,
  два: 2, две: 2, двух: 2,
  три: 3, трех: 3, трёх: 3,
  четыре: 4, пять: 5, шесть: 6, семь: 7, восемь: 8, девять: 9, десять: 10,
  пару: 2, пара: 2,
};

export function parseQuantity(text: string): { count: number | null; grams: number | null } {
  const gramsMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(г|гр|грамм)/i);
  if (gramsMatch) return { count: null, grams: Number(gramsMatch[1].replace(",", ".")) };
  const digit = text.match(/(\d+(?:[.,]\d+)?)\s*(шт|штук|штуки|куск|хинкал|порц)?/i);
  if (digit) return { count: Number(digit[1].replace(",", ".")), grams: null };
  for (const [word, n] of Object.entries(NUMBER_WORDS)) {
    if (text.includes(word)) return { count: n, grams: null };
  }
  if (/\bтарелк/.test(text)) return { count: 1, grams: null };
  if (/\bстакан/.test(text)) return { count: 1, grams: 250 };
  if (/\bпорци/.test(text)) return { count: 1, grams: null };
  return { count: null, grams: null };
}

export function findFoods(text: string): FoodRef[] {
  const lower = text.toLowerCase();
  return FOODS.filter((food) => food.keys.some((key) => lower.includes(key)));
}
