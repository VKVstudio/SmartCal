import { applyPortionMath, atwaterKcal } from "./nutrition";
import type { HealthProfile, RecognitionItem } from "./types";

export interface FoodVariant {
  id: string;
  label: string;
  protein100: number;
  fat100: number;
  carbs100: number;
}

export interface FoodRef {
  key: string;
  keys: string[];
  exclude?: string[];
  wordStart?: boolean;
  name: string;
  grams: number;
  protein100: number;
  fat100: number;
  carbs100: number;
  unit?: "piece" | "portion" | "tsp" | "ml";
  pieceGrams?: number;
  maxSensibleSinglePiece?: number;
  variants?: FoodVariant[];
  note?: string;
}

function kcalOf(p: number, f: number, c: number): number {
  return atwaterKcal(p, f, c, 0);
}

/**
 * Curated Russian / CIS / packaged food catalog.
 * Macros per 100g are cross-checked against strict 4-9-4 calculation.
 * Calibrated against real kitchen sanity checks (bread crisps, Orion Choco-Pie,
 * lean pork loin vs fatty ham, semi-hard mozzarella, small eggs, cottage cheese 0-9%).
 */
export const FOODS: FoodRef[] = [
  // Packaged & baked staples
  {
    key: "choco_pie",
    keys: ["choco-pie", "choco pie", "чокопай", "чоко пай", "orion choco"],
    name: "Orion Choco-Pie",
    grams: 30,
    protein100: 4.3,
    fat100: 17.3,
    carbs100: 64.0,
    unit: "piece",
    pieceGrams: 30,
    maxSensibleSinglePiece: 34,
    note: "Стандартное пирожное 1 шт. ~30 г",
  },
  {
    key: "crispbread",
    keys: ["хлебц", "хлебец"],
    wordStart: true,
    name: "Хлебцы пшеничные",
    grams: 7.5,
    protein100: 10.0,
    fat100: 2.0,
    carbs100: 65.0,
    unit: "piece",
    pieceGrams: 7.5,
    maxSensibleSinglePiece: 10,
    note: "Круглый хрустящий хлебец ~7–8 г/шт.",
  },
  {
    key: "lavash",
    keys: ["лаваш"],
    wordStart: true,
    name: "Лаваш тонкий",
    grams: 50,
    protein100: 9.0,
    fat100: 1.2,
    carbs100: 56.0,
    unit: "piece",
    pieceGrams: 50,
  },
  {
    key: "bread",
    keys: ["хлеб", "батон", "тост"],
    exclude: ["хлебц", "хлебец", "бутерброд"],
    wordStart: true,
    name: "Хлеб",
    grams: 30,
    protein100: 7.5,
    fat100: 1.5,
    carbs100: 46.0,
    unit: "piece",
    pieceGrams: 30,
  },

  // Meat & poultry with leanness profiles
  {
    key: "pork_lean",
    keys: [
      "карбонад",
      "балык",
      "постная свинина",
      "постной свинины",
      "свинина без жира",
      "свинины без жира",
      "свинина нежирн",
      "нежирная свинина",
      "вырезка свин",
      "свиная вырезка",
    ],
    name: "Свиной карбонад (постный)",
    grams: 35,
    protein100: 19.0,
    fat100: 7.5,
    carbs100: 0.5,
    variants: [
      { id: "lean", label: "Постное", protein100: 19.0, fat100: 7.5, carbs100: 0.5 },
      { id: "medium", label: "Среднее", protein100: 16.5, fat100: 14.0, carbs100: 1.0 },
      { id: "fatty", label: "Жирное", protein100: 14.0, fat100: 23.0, carbs100: 1.0 },
    ],
  },
  {
    key: "ham_sliced",
    keys: ["ветчин", "корейк", "буженин", "свиная шейк", "мясная нарезка", "нарезка мясн"],
    wordStart: true,
    name: "Ветчина / мясная нарезка",
    grams: 30,
    protein100: 16.5,
    fat100: 14.0,
    carbs100: 1.0,
    variants: [
      { id: "lean", label: "Постное", protein100: 19.0, fat100: 7.5, carbs100: 0.5 },
      { id: "medium", label: "Среднее", protein100: 16.5, fat100: 14.0, carbs100: 1.0 },
      { id: "fatty", label: "Жирное", protein100: 14.0, fat100: 23.0, carbs100: 1.0 },
    ],
  },
  {
    key: "chicken_breast",
    keys: ["куриная грудк", "грудка кури", "филе кури", "куриц", "курин", "курочк"],
    exclude: ["кожей", "с кож", "салат", "яйц", "яиц", "яичниц", "омлет"],
    wordStart: true,
    name: "Куриная грудка (без кожи)",
    grams: 150,
    protein100: 29.5,
    fat100: 3.6,
    carbs100: 0.0,
    variants: [
      { id: "lean", label: "Без кожи", protein100: 29.5, fat100: 3.6, carbs100: 0.0 },
      { id: "medium", label: "Бедро без кожи", protein100: 23.0, fat100: 9.0, carbs100: 0.0 },
      { id: "fatty", label: "С кожей", protein100: 20.0, fat100: 15.0, carbs100: 0.0 },
    ],
  },
  {
    key: "chicken_skin",
    keys: ["курица с кожей", "куриное бедро с кожей", "окорочок"],
    name: "Курица с кожей",
    grams: 150,
    protein100: 20.0,
    fat100: 15.0,
    carbs100: 0.0,
  },
  {
    key: "turkey",
    keys: ["индейк"],
    wordStart: true,
    name: "Филе индейки",
    grams: 150,
    protein100: 27.0,
    fat100: 3.0,
    carbs100: 0.0,
  },
  {
    key: "beef_lean",
    keys: ["говядин", "телятин"],
    wordStart: true,
    name: "Говядина постная",
    grams: 150,
    protein100: 24.0,
    fat100: 9.0,
    carbs100: 0.0,
  },
  {
    key: "fish",
    keys: ["рыб", "лосос", "семг", "сёмг", "форел", "треск", "тунец", "минтай", "горбуш"],
    wordStart: true,
    name: "Рыба",
    grams: 150,
    protein100: 20.0,
    fat100: 6.5,
    carbs100: 0.0,
    variants: [
      { id: "lean", label: "Белая нежирная", protein100: 19.0, fat100: 2.0, carbs100: 0.0 },
      { id: "medium", label: "Средняя", protein100: 20.0, fat100: 6.5, carbs100: 0.0 },
      { id: "fatty", label: "Красная жирная", protein100: 20.0, fat100: 13.0, carbs100: 0.0 },
    ],
  },

  // Cheese & dairy
  {
    key: "mozzarella",
    keys: ["моцарелл", "моцарэлл", "моцарел"],
    wordStart: true,
    name: "Сыр моцарелла",
    grams: 25,
    protein100: 22.0,
    fat100: 21.0,
    carbs100: 2.0,
    variants: [
      { id: "lean", label: "Лёгкий", protein100: 24.0, fat100: 12.0, carbs100: 2.0 },
      { id: "medium", label: "Моцарелла", protein100: 22.0, fat100: 21.0, carbs100: 2.0 },
      { id: "fatty", label: "Твёрдый", protein100: 25.0, fat100: 27.0, carbs100: 0.0 },
    ],
  },
  {
    key: "cheese",
    keys: ["сыр"],
    exclude: ["сырник", "моцарелл", "моцарэлл", "сырой", "сырая", "сырое", "сырые", "сырок", "сырки", "сыроп", "сырокопч", "сыровял", "сырых", "сыром"],
    wordStart: true,
    name: "Сыр полутвёрдый",
    grams: 20,
    protein100: 25.0,
    fat100: 27.0,
    carbs100: 0.0,
    variants: [
      { id: "lean", label: "Лёгкий", protein100: 28.0, fat100: 15.0, carbs100: 0.5 },
      { id: "medium", label: "Полутвёрдый", protein100: 22.0, fat100: 21.0, carbs100: 1.5 },
      { id: "fatty", label: "Твёрдый", protein100: 25.0, fat100: 27.0, carbs100: 0.0 },
    ],
  },
  {
    key: "cottage_0",
    keys: ["творог 0", "творог обезжир", "обезжиренный творог", "творог 0%"],
    name: "Творог 0%",
    grams: 180,
    protein100: 18.0,
    fat100: 0.5,
    carbs100: 1.8,
  },
  {
    key: "cottage_15",
    keys: ["творог 1,5", "творог 1.5", "творог 2%"],
    name: "Творог 1,5%",
    grams: 180,
    protein100: 17.5,
    fat100: 1.5,
    carbs100: 2.5,
  },
  {
    key: "cottage_9",
    keys: ["творог 9"],
    name: "Творог 9%",
    grams: 180,
    protein100: 16.0,
    fat100: 9.0,
    carbs100: 3.0,
  },
  {
    key: "cottage_5",
    keys: ["творог 5", "творог"],
    exclude: ["сырник", "творожн", "0%", "1,5", "1.5", "2%", "9%", "обезжир"],
    wordStart: true,
    name: "Творог 5%",
    grams: 180,
    protein100: 16.5,
    fat100: 5.0,
    carbs100: 3.0,
    variants: [
      { id: "0", label: "0%", protein100: 18.0, fat100: 0.5, carbs100: 1.8 },
      { id: "1.5", label: "1,5%", protein100: 17.5, fat100: 1.5, carbs100: 2.5 },
      { id: "5", label: "5%", protein100: 16.5, fat100: 5.0, carbs100: 3.0 },
      { id: "9", label: "9%", protein100: 16.0, fat100: 9.0, carbs100: 3.0 },
    ],
  },
  {
    key: "sour_cream",
    keys: ["сметан"],
    wordStart: true,
    name: "Сметана 15%",
    grams: 25,
    protein100: 2.8,
    fat100: 15.0,
    carbs100: 3.6,
    variants: [
      { id: "lean", label: "10%", protein100: 3.0, fat100: 10.0, carbs100: 3.8 },
      { id: "medium", label: "15%", protein100: 2.8, fat100: 15.0, carbs100: 3.6 },
      { id: "fatty", label: "20%", protein100: 2.5, fat100: 20.0, carbs100: 3.4 },
    ],
  },
  {
    key: "yogurt",
    keys: ["йогурт", "греческий йогурт", "йогурт греческ"],
    exclude: ["салат"],
    wordStart: true,
    name: "Йогурт натуральный",
    grams: 150,
    protein100: 6.5,
    fat100: 2.5,
    carbs100: 4.5,
  },
  {
    key: "kefir",
    keys: ["кефир"],
    wordStart: true,
    name: "Кефир 2,5%",
    grams: 250,
    protein100: 3.0,
    fat100: 2.5,
    carbs100: 4.0,
    unit: "ml",
  },
  {
    key: "milk",
    keys: ["молок"],
    exclude: ["сгущён", "сгущен", "шокол", "сухое"],
    wordStart: true,
    name: "Молоко 2,5%",
    grams: 200,
    protein100: 2.9,
    fat100: 2.5,
    carbs100: 4.7,
    unit: "ml",
  },

  // Eggs
  {
    key: "egg",
    keys: ["яйц", "яиц", "яичниц", "омлет"],
    wordStart: true,
    name: "Яйцо куриное",
    grams: 52,
    protein100: 12.7,
    fat100: 11.5,
    carbs100: 0.7,
    unit: "piece",
    pieceGrams: 52,
    variants: [
      { id: "s2", label: "С2 (43 г)", protein100: 12.7, fat100: 11.5, carbs100: 0.7 },
      { id: "s1", label: "С1 (52 г)", protein100: 12.7, fat100: 11.5, carbs100: 0.7 },
      { id: "s0", label: "С0 (62 г)", protein100: 12.7, fat100: 11.5, carbs100: 0.7 },
    ],
  },

  // Oils
  {
    key: "oil",
    keys: ["масло растительн", "оливковое масло", "подсолнечное масло", "масло для жарки"],
    name: "Масло растительное",
    grams: 5,
    protein100: 0.0,
    fat100: 99.9,
    carbs100: 0.0,
    unit: "tsp",
    pieceGrams: 5,
  },

  // Drinks
  {
    key: "tea_plain",
    keys: ["чай без сахара", "чёрный чай", "черный чай", "зелёный чай", "зеленый чай", "чай"],
    exclude: ["молоком", "сахар", "латте", "матча", "чайная", "чайной", "мёд", "мед", "сироп", "варень", "сладк", "сгущ"],
    wordStart: true,
    name: "Чёрный чай без сахара",
    grams: 250,
    protein100: 0.0,
    fat100: 0.0,
    carbs100: 0.0,
    unit: "ml",
  },
  {
    key: "coffee_milk",
    keys: ["кофе с молоком", "капучино", "латте", "кофе раф"],
    wordStart: true,
    name: "Кофе с молоком",
    grams: 200,
    protein100: 1.8,
    fat100: 1.6,
    carbs100: 2.8,
    unit: "ml",
  },

  // CIS / Armenian / Georgian / everyday dishes
  { key: "borsch", keys: ["борщ"], wordStart: true, name: "Борщ", grams: 350, protein100: 2.6, fat100: 2.0, carbs100: 5.1 },
  { key: "shchi", keys: ["щи"], exclude: ["овощ", "лещ", "хрустящ", "вещ"], wordStart: true, name: "Щи", grams: 350, protein100: 2.2, fat100: 1.8, carbs100: 4.8 },
  { key: "okroshka", keys: ["окрошк"], wordStart: true, name: "Окрошка", grams: 350, protein100: 3.0, fat100: 2.2, carbs100: 5.5 },
  { key: "khash", keys: ["хаш"], exclude: ["хашбраун"], wordStart: true, name: "Хаш", grams: 400, protein100: 8.5, fat100: 5.5, carbs100: 1.0 },
  { key: "kharcho", keys: ["харчо"], wordStart: true, name: "Харчо", grams: 350, protein100: 4.5, fat100: 3.5, carbs100: 5.0 },
  { key: "khinkali", keys: ["хинкал"], wordStart: true, name: "Хинкали", grams: 80, protein100: 10.0, fat100: 9.0, carbs100: 24.0, unit: "piece", pieceGrams: 80 },
  { key: "dolma", keys: ["долм", "толм"], wordStart: true, name: "Долма", grams: 40, protein100: 7.0, fat100: 8.0, carbs100: 11.0, unit: "piece", pieceGrams: 40 },
  { key: "pelmeni", keys: ["пельмен"], wordStart: true, name: "Пельмени", grams: 250, protein100: 11.0, fat100: 12.0, carbs100: 24.0 },
  { key: "buckwheat", keys: ["гречк"], wordStart: true, name: "Гречка варёная", grams: 200, protein100: 4.2, fat100: 1.1, carbs100: 21.0 },
  { key: "rice", keys: ["рис"], exclude: ["рисовые хлебцы", "рисов", "ирис", "барбарис"], wordStart: true, name: "Рис варёный", grams: 200, protein100: 2.7, fat100: 0.3, carbs100: 28.0 },
  { key: "pasta", keys: ["макарон", "паст"], exclude: ["арахис", "шокол", "пастил", "паштет", "томат"], wordStart: true, name: "Макароны варёные", grams: 220, protein100: 5.5, fat100: 1.0, carbs100: 30.0 },
  { key: "oatmeal", keys: ["овсян"], wordStart: true, name: "Овсянка на воде", grams: 250, protein100: 3.2, fat100: 1.8, carbs100: 15.0 },
  { key: "cutlet", keys: ["котлет"], wordStart: true, name: "Котлета", grams: 100, protein100: 14.0, fat100: 15.0, carbs100: 8.0, unit: "piece", pieceGrams: 100 },
  { key: "shawarma", keys: ["шаурм", "шаверм"], wordStart: true, name: "Шаурма", grams: 300, protein100: 11.0, fat100: 10.0, carbs100: 20.0 },
  { key: "plov", keys: ["плов"], wordStart: true, name: "Плов", grams: 300, protein100: 6.0, fat100: 7.0, carbs100: 20.0 },
  { key: "shashlik", keys: ["шашлык"], wordStart: true, name: "Шашлык", grams: 200, protein100: 20.0, fat100: 14.0, carbs100: 1.0 },
  { key: "khachapuri", keys: ["хачапур"], wordStart: true, name: "Хачапури", grams: 250, protein100: 10.0, fat100: 14.0, carbs100: 26.0 },
  { key: "salad", keys: ["салат"], wordStart: true, name: "Салат овощной", grams: 200, protein100: 1.5, fat100: 4.5, carbs100: 5.0 },
  { key: "soup", keys: ["суп"], wordStart: true, name: "Суп", grams: 350, protein100: 2.5, fat100: 1.8, carbs100: 5.0 },
  { key: "potato", keys: ["картош", "картофел", "пюре"], exclude: ["суп"], wordStart: true, name: "Картофель", grams: 200, protein100: 2.0, fat100: 0.4, carbs100: 18.0 },
  { key: "sandwich", keys: ["бутерброд"], wordStart: true, name: "Бутерброд", grams: 80, protein100: 9.0, fat100: 9.5, carbs100: 28.0, unit: "piece", pieceGrams: 80 },
  { key: "banana", keys: ["банан"], wordStart: true, name: "Банан", grams: 120, protein100: 1.1, fat100: 0.3, carbs100: 23.0, unit: "piece", pieceGrams: 120 },
  { key: "apple", keys: ["яблок"], wordStart: true, name: "Яблоко", grams: 150, protein100: 0.3, fat100: 0.2, carbs100: 14.0, unit: "piece", pieceGrams: 150 },
];

export function foodKcal100(ref: FoodRef): number {
  return kcalOf(ref.protein100, ref.fat100, ref.carbs100);
}

const NUMBER_WORDS: Record<string, number> = {
  один: 1, одна: 1, одно: 1, одну: 1,
  два: 2, две: 2, двух: 2,
  три: 3, трех: 3, трёх: 3,
  четыре: 4, пять: 5, шесть: 6, семь: 7, восемь: 8, девять: 9, десять: 10,
  пару: 2, пара: 2,
  полтора: 1.5, полторы: 1.5,
  пол: 0.5, половину: 0.5, половина: 0.5,
};

function matchesKey(text: string, key: string, wordStart?: boolean): boolean {
  if (!wordStart) return text.includes(key);
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(?:^|[^\\p{L}])${escaped}`, "iu");
  return re.test(text);
}

export function parseQuantity(text: string): { count: number | null; grams: number | null } {
  // Strip fat percentages (e.g. "5%", "1,5%") and egg grade codes (С0/С1/С2)
  // so "творог 5%" is never parsed as 5 × 180g = 900g!
  const cleaned = text
    .toLowerCase()
    .replace(/\d+(?:[.,]\d+)?\s*%/g, " ")
    .replace(/(?:^|[^\p{L}])[сc]\s*[012](?=$|[^\p{L}\d])/giu, " ");

  const gramsMatch = cleaned.match(/(\d+(?:[.,]\d+)?)\s*(?:г|гр|грамм|мл)(?=$|[^\p{L}])/iu);
  if (gramsMatch) return { count: null, grams: Number(gramsMatch[1].replace(",", ".")) };

  const digitWithUnit = cleaned.match(/(\d+(?:[.,]\d+)?)\s*(?:шт|штук|штуки|куск|хинкал|порц|ломт|яйц|яиц|хлебц)/iu);
  if (digitWithUnit) return { count: Number(digitWithUnit[1].replace(",", ".")), grams: null };

  const standaloneDigit = cleaned.match(/(?:^|[^\p{L}\d])(\d+(?:[.,]\d+)?)(?=$|[^\p{L}\d])/u);
  if (standaloneDigit) {
    const val = Number(standaloneDigit[1].replace(",", "."));
    if (val > 0 && val <= 20) return { count: val, grams: null };
  }

  for (const [word, n] of Object.entries(NUMBER_WORDS)) {
    const re = new RegExp(`(?:^|[^\\p{L}])${word}(?=$|[^\\p{L}])`, "iu");
    if (re.test(cleaned)) return { count: n, grams: null };
  }

  if (/(?:^|[^\p{L}])тарелк/iu.test(cleaned)) return { count: 1, grams: null };
  if (/(?:^|[^\p{L}])стакан/iu.test(cleaned)) return { count: 1, grams: 250 };
  if (/(?:^|[^\p{L}])порци/iu.test(cleaned)) return { count: 1, grams: null };
  return { count: null, grams: null };
}

export function findFoods(text: string): FoodRef[] {
  const lower = text.toLowerCase();
  return FOODS.filter((food) => {
    if (food.exclude?.some((ex) => lower.includes(ex))) return false;
    return food.keys.some((key) => matchesKey(lower, key, food.wordStart));
  });
}

export function matchCatalogFood(name: string): FoodRef | null {
  const lower = name.toLowerCase().trim();
  if (!lower) return null;
  let best: { ref: FoodRef; len: number } | null = null;
  for (const ref of FOODS) {
    if (ref.exclude?.some((ex) => lower.includes(ex))) continue;
    for (const key of ref.keys) {
      if (matchesKey(lower, key, ref.wordStart) && (!best || key.length > best.len)) {
        best = { ref, len: key.length };
      }
    }
  }
  return best?.ref ?? null;
}

export function catalogItemFromRef(ref: FoodRef, grams = ref.grams, name = ref.name): RecognitionItem {
  const per = {
    kcal: foodKcal100(ref),
    protein_g: ref.protein100,
    fat_g: ref.fat100,
    carbs_g: ref.carbs100,
    fiber_g: 0,
  };
  return applyPortionMath(
    {
      name,
      grams,
      kcal: 0,
      protein_g: 0,
      fat_g: 0,
      carbs_g: 0,
      fiber_g: 0,
      per_100g: per,
      source: "catalog",
      kcal_warning: false,
      confidence: 0.9,
      notes: ref.note || "",
      catalog_key: ref.key,
      piece_grams: ref.pieceGrams ?? null,
    },
    grams,
  );
}

/**
 * Apply quick leanness / fat-percentage / egg-grade variant chip without calling any LLM.
 * Preserves piece count for eggs (e.g. 3×С2 -> 3×С0) and updates item name accurately.
 */
export function applyVariantProfile(item: RecognitionItem, variant: string): RecognitionItem {
  const ref = (item.catalog_key && FOODS.find((f) => f.key === item.catalog_key)) || matchCatalogFood(item.name);
  const v = variant.toLowerCase();

  if (ref?.variants?.length) {
    const matched = ref.variants.find((entry) => entry.id === v || entry.label.toLowerCase() === v);
    if (matched) {
      let nextGrams = item.grams;
      let nextPieceGrams = item.piece_grams ?? ref.pieceGrams ?? null;
      let nextName = item.name;

      if (ref.key === "egg" && (v === "s2" || v === "s1" || v === "s0")) {
        const prevPiece = item.piece_grams || 43.3;
        const count = Math.max(1, Math.round(item.grams / prevPiece));
        nextPieceGrams = v === "s2" ? 43 : v === "s1" ? 52 : 62;
        nextGrams = count * nextPieceGrams;
        nextName = count === 1 ? `Яйцо куриное (${matched.id.toUpperCase()})` : `Яйца куриные (${count} шт., ${matched.id.toUpperCase()})`;
      } else if (ref.key.startsWith("cottage")) {
        nextName = `Творог ${matched.label}`;
      } else if (ref.key === "pork_lean" || ref.key === "ham_sliced") {
        nextName = item.name.replace(/\s*\((?:постное?|среднее|жирное?)\)/gi, "").trim() + ` (${matched.label.toLowerCase()})`;
      }

      return applyPortionMath(
        {
          ...item,
          name: nextName,
          per_100g: {
            kcal: kcalOf(matched.protein100, matched.fat100, matched.carbs100),
            protein_g: matched.protein100,
            fat_g: matched.fat100,
            carbs_g: matched.carbs100,
            fiber_g: 0,
          },
          source: "catalog",
          variant: matched.id,
          piece_grams: nextPieceGrams,
          notes: `Профиль: ${matched.label}`,
        },
        nextGrams,
      );
    }
  }

  // Idempotent generic lean/medium/fatty adjustments for non-catalog foods
  if (v === "medium") {
    return { ...item, variant: "medium" };
  }
  if (v === "lean" && item.variant !== "lean") {
    const per = { ...item.per_100g };
    per.fat_g = Math.max(1, Math.round(per.fat_g * 0.55 * 10) / 10);
    per.protein_g = Math.round(per.protein_g * 1.12 * 10) / 10;
    per.kcal = kcalOf(per.protein_g, per.fat_g, per.carbs_g);
    return applyPortionMath({ ...item, per_100g: per, source: "estimated", variant: "lean", notes: "Постный вариант" }, item.grams);
  }
  if (v === "fatty" && item.variant !== "fatty") {
    const per = { ...item.per_100g };
    per.fat_g = Math.min(45, Math.round(per.fat_g * 1.45 * 10) / 10);
    per.protein_g = Math.round(per.protein_g * 0.9 * 10) / 10;
    per.kcal = kcalOf(per.protein_g, per.fat_g, per.carbs_g);
    return applyPortionMath({ ...item, per_100g: per, source: "estimated", variant: "fatty", notes: "Более жирный вариант" }, item.grams);
  }
  return item;
}

export function createOilItem(tsp: 0.5 | 1): RecognitionItem {
  const grams = tsp === 0.5 ? 2.5 : 5;
  const label = tsp === 0.5 ? "Масло растительное (½ ч. л.)" : "Масло растительное (1 ч. л.)";
  const oilRef = FOODS.find((f) => f.key === "oil")!;
  return catalogItemFromRef(oilRef, grams, label);
}

import { analyzeMedicalProfile, type MedicalFlags } from "./medical-rules";
import type { GoalMode, HealthState } from "./types";

export interface TopUpOption {
  name: string;
  portion: string;
  grams: number;
  protein_g: number;
  fat_g: number;
  carbs_g: number;
  kcal: number;
  fat_label: string;
}

function formatFatLabel(fatG: number): string {
  if (fatG < 1) return "меньше 1 г";
  return `${Math.round(fatG * 10) / 10} г`;
}

/** Deterministic macro top-up engine synchronized between Coach and the top-up modal. */
export function suggestTopUps(
  remaining: { kcal: number; protein_g: number; fat_g: number; carbs_g: number },
  goalMode: GoalMode = "lose",
  profile?: Partial<HealthProfile> | null,
  explicitFlags?: Partial<MedicalFlags> | null,
  healthState: HealthState = "calm",
): { title: string; subtitle: string; items: TopUpOption[] } {
  const banned = `${profile?.allergies || ""} ${profile?.disliked_foods || ""}`.toLowerCase();
  const med = analyzeMedicalProfile(profile?.medical_conditions || "", profile?.medical_notes || "", "", healthState);
  const avoidLactoseDairy = Boolean(explicitFlags?.avoidHighFodmapDairy ?? med.flags.avoidHighFodmapDairy) || Boolean(explicitFlags?.gentleGi ?? med.flags.gentleGi);
  const flare = healthState === "flare" || Boolean(explicitFlags?.flareMode ?? med.flags.flareMode);
  const lowFatLeft = remaining.fat_g < 5 && goalMode !== "gain";
  const needKcalToo = remaining.kcal >= 350 && remaining.protein_g >= 15;

  const catalog = [
    { name: "Творог 1,5%", portion: "150 г", grams: 150, protein_g: 26.3, fat_g: 2.3, carbs_g: 3.8, kcal: 141, tags: ["молок", "лактоз", "молочк", "бкм", "казеин", "творог"], dairy: true, gentle: false, highEnergy: false },
    { name: "Белая рыба на пару (треска)", portion: "130 г", grams: 130, protein_g: 23.4, fat_g: 0.9, carbs_g: 0, kcal: 102, tags: ["рыб", "треск", "морепрод"], dairy: false, gentle: true, highEnergy: false },
    { name: "Филе индейки запечённое", portion: "120 г", grams: 120, protein_g: 32.4, fat_g: 3.6, carbs_g: 0, kcal: 162, tags: ["индейк", "птиц"], dairy: false, gentle: true, highEnergy: false },
    { name: "Запечённая куриная грудка", portion: "120 г", grams: 120, protein_g: 35.4, fat_g: 4.3, carbs_g: 0, kcal: 180, tags: ["куриц", "курятин", "куру", "птиц"], dairy: false, gentle: true, highEnergy: false },
    { name: "2 варёных яйца С1", portion: "104 г", grams: 104, protein_g: 13.2, fat_g: 12.0, carbs_g: 0.7, kcal: 164, tags: ["яйц", "яиц"], dairy: false, gentle: !flare, highEnergy: true },
    { name: "Яичный белок на пару (3 шт.)", portion: "100 г", grams: 100, protein_g: 11.0, fat_g: 0.2, carbs_g: 0.7, kcal: 50, tags: ["яйц", "яиц", "белок"], dairy: false, gentle: true, highEnergy: false },
    { name: "Йогурт натуральный", portion: "180 г", grams: 180, protein_g: 11.7, fat_g: 4.5, carbs_g: 8.1, kcal: 120, tags: ["молок", "лактоз", "молочк", "бкм", "казеин", "йогурт"], dairy: true, gentle: false, highEnergy: false },
    { name: "Тунец в собственном соку", portion: "120 г", grams: 120, protein_g: 27.0, fat_g: 0.9, carbs_g: 0, kcal: 117, tags: ["рыб", "тунец", "морепрод"], dairy: false, gentle: true, highEnergy: false },
    { name: "Рис с индейкой (тёплый)", portion: "260 г", grams: 260, protein_g: 26.0, fat_g: 4.2, carbs_g: 36.0, kcal: 286, tags: ["индейк", "птиц", "рис"], dairy: false, gentle: true, highEnergy: true },
    { name: "Овсянка с бананом и белком", portion: "250 г", grams: 250, protein_g: 18.0, fat_g: 4.5, carbs_g: 42.0, kcal: 280, tags: ["овсян", "банан", "глютен", "яйц", "яиц", "молок", "лактоз"], dairy: false, gentle: true, highEnergy: true },
    { name: "Лосось запечённый с рисом", portion: "240 г", grams: 240, protein_g: 28.0, fat_g: 14.0, carbs_g: 30.0, kcal: 360, tags: ["рыб", "лосос", "рис", "морепрод"], dairy: false, gentle: !flare, highEnergy: true },
  ];

  const filtered = catalog.filter((o) => {
    if (o.tags.some((t) => banned.includes(t))) return false;
    if (avoidLactoseDairy && o.dairy) return false;
    if (flare && !o.gentle) return false;
    if (lowFatLeft && o.fat_g > 4.5) return false;
    return true;
  });

  const sorted = [...filtered].sort((a, b) => {
    if (goalMode === "gain" || needKcalToo) {
      return Number(b.highEnergy) - Number(a.highEnergy) || b.kcal - a.kcal;
    }
    if (lowFatLeft) {
      return a.fat_g - b.fat_g || b.protein_g - a.protein_g;
    }
    return b.protein_g / Math.max(1, b.kcal) - a.protein_g / Math.max(1, a.kcal);
  });

  const title = needKcalToo || goalMode === "gain" ? "Чем добрать калории и белок" : "Чем добрать белок";
  const fatRem = Math.round(remaining.fat_g);
  const subtitle = lowFatLeft
    ? `Осталось около ${Math.max(0, Math.round(remaining.protein_g))} г белка и ${fatRem < 1 ? "меньше 1 г" : `${fatRem} г`} жиров. Подобрали постные безопасные варианты.`
    : `Осталось около ${Math.max(0, Math.round(remaining.kcal))} ккал и ${Math.max(0, Math.round(remaining.protein_g))} г белка (жиров в остатке: ${fatRem < 1 ? "меньше 1 г" : `${fatRem} г`}).`;

  return {
    title,
    subtitle,
    items: sorted.slice(0, 4).map(({ tags: _t, dairy: _d, gentle: _g, highEnergy: _h, ...pub }) => ({
      ...pub,
      fat_label: formatFatLabel(pub.fat_g),
    })),
  };
}

/** Zero-token protein booster suggestions strictly respecting user allergies, dislikes, and medical guidance. */
export function suggestProteinBoosters(
  remainingProtein: number,
  profile?: Partial<HealthProfile> | null,
): Array<{ name: string; portion: string; grams: number; protein_g: number; fat_g: number; carbs_g: number; kcal: number }> {
  const res = suggestTopUps(
    { kcal: remainingProtein > 18 ? 300 : 180, protein_g: remainingProtein, fat_g: 15, carbs_g: 30 },
    "lose",
    profile,
  );
  return res.items.map(({ fat_label: _f, ...rest }) => rest);
}
