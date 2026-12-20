import { describe, expect, it } from "vitest";
import { catalogItemFromRef, FOODS } from "../shared/foods";
import { atwaterKcal, suggestMealType } from "../shared/nutrition";
import { parseRecognition } from "../shared/recognition";
import { findStrayEnglishWords, sanitizeDishName, sanitizeRussianText } from "../shared/sanitize";

describe("KBJU calibration sanity checks (3 real cases)", () => {
  it("Case 1: 2 wheat crispbreads + lean pork loin + thin mozzarella ≈ 180 kcal (150–220)", () => {
    const parsed = parseRecognition({
      items: [
        // Simulate old LLM overestimates: 24g crispbreads, fatty pink ham, heavy mozzarella
        { name: "Пшеничные хлебцы", grams: 24, kcal: 90, protein_g: 2.4, fat_g: 0.5, carbs_g: 16, per_100g: { kcal: 375, protein_g: 10, fat_g: 2, carbs_g: 67, fiber_g: 0 }, confidence: 0.8 },
        { name: "Свиной карбонад (постный)", grams: 35, kcal: 95, protein_g: 5, fat_g: 8, carbs_g: 0.3, per_100g: { kcal: 272, protein_g: 14, fat_g: 23, carbs_g: 1, fiber_g: 0 }, confidence: 0.7 },
        { name: "Сыр моцарэлла", grams: 25, kcal: 90, protein_g: 6, fat_g: 7, carbs_g: 0.5, per_100g: { kcal: 359, protein_g: 24, fat_g: 28, carbs_g: 2, fiber_g: 0 }, confidence: 0.7 },
      ],
    });
    expect(parsed.items[0].grams).toBe(15); // corrected from 24g to 2×7.5g
    expect(parsed.items[2].name).toBe("Сыр моцарелла"); // typo fixed!
    expect(parsed.total.kcal).toBeGreaterThanOrEqual(150);
    expect(parsed.total.kcal).toBeLessThanOrEqual(220);
    expect(parsed.total.protein_g).toBeGreaterThanOrEqual(11.5);
    expect(parsed.total.protein_g).toBeLessThanOrEqual(16.5);
  });

  it("Case 2: 3 small eggs + lean pork 20g + grated mozzarella 10g + plain black tea ≈ 253 kcal (225–285)", () => {
    const items = [
      catalogItemFromRef(FOODS.find((f) => f.key === "egg")!, 130, "Яйца куриные (3 мелких)"),
      catalogItemFromRef(FOODS.find((f) => f.key === "pork_lean")!, 20, "Свиной карбонад (постный)"),
      catalogItemFromRef(FOODS.find((f) => f.key === "mozzarella")!, 10, "Сыр моцарелла (тёрый)"),
      catalogItemFromRef(FOODS.find((f) => f.key === "tea_plain")!, 250, "Чёрный чай без сахара"),
    ];
    const parsed = parseRecognition({ items });
    expect(parsed.items[2].name).toBe("Сыр моцарелла (тёртый)"); // typo fixed!
    expect(parsed.items[3].kcal).toBe(0);
    expect(parsed.total.kcal).toBeGreaterThanOrEqual(225);
    expect(parsed.total.kcal).toBeLessThanOrEqual(285);
    expect(parsed.total.protein_g).toBeGreaterThanOrEqual(20.5);
    expect(parsed.total.protein_g).toBeLessThanOrEqual(25);
  });

  it("Case 3: Orion Choco-Pie 1 pc corrected from 45g to 30g, exact 4-9-4, clean title", () => {
    const parsed = parseRecognition({
      items: [
        {
          name: "Orion Choco-Pie Кола (шо",
          grams: 45,
          kcal: 216,
          protein_g: 2.5,
          fat_g: 10.4,
          carbs_g: 30.6,
          per_100g: { kcal: 480, protein_g: 5.6, fat_g: 23, carbs_g: 68, fiber_g: 0 },
          confidence: 0.85,
        },
      ],
    });
    const item = parsed.items[0];
    expect(item.name).toBe("Orion Choco-Pie Кола"); // no broken "(шо"!
    expect(item.grams).toBe(30);
    expect(item.kcal).toBe(atwaterKcal(item.protein_g, item.fat_g, item.carbs_g, 0));
    expect(item.kcal).toBeGreaterThanOrEqual(120);
    expect(item.kcal).toBeLessThanOrEqual(140);
  });
});

describe("Russian sanitizer & anti-leak guards", () => {
  it("fixes typos and broken trailing parenthesis", () => {
    expect(sanitizeDishName("моцарэлла тёрый")).toBe("Моцарелла тёртый");
    expect(sanitizeDishName("Orion Choco-Pie Кола (шо")).toBe("Orion Choco-Pie Кола");
    expect(sanitizeDishName("Orion Choco-Pie (с какой-то длинной глазурью")).toBe("Orion Choco-Pie");
    expect(sanitizeDishName("Творгог 5%")).toBe("Творог 5%");
    expect(sanitizeDishName("Творог нежирный")).toBe("Творог 0%");
  });

  it("strips English insertions and system leaks", () => {
    const raw = "Итоговые калории пересчитает сервер. Это не forbid: сделай gentle Mobility и новая маршрута в leisure, longer loop.";
    const clean = sanitizeRussianText(raw);
    expect(clean).not.toMatch(/сервер/i);
    expect(findStrayEnglishWords(clean)).toEqual([]);
    expect(clean).toMatch(/новый маршрут/i);
    expect(clean).toMatch(/в спокойном темпе/i);
  });

  it("prevents substring collisions, % count bugs, and keeps variant edits", async () => {
    const { matchCatalogFood, parseQuantity, applyVariantProfile, catalogItemFromRef, FOODS, suggestProteinBoosters } = await import("../shared/foods");
    const { demoRecalcItems } = await import("../shared/demo");
    expect(parseQuantity("творог 5%").count).toBeNull();
    expect(parseQuantity("3 хлебца").count).toBe(3);
    expect(matchCatalogFood("тушёные овощи")).toBeNull();
    expect(matchCatalogFood("арахисовая паста")).toBeNull();
    expect(matchCatalogFood("греческий салат")?.key).toBe("salad");
    expect(matchCatalogFood("сырой помидор")).toBeNull();
    expect(matchCatalogFood("рафаэлло")).toBeNull();
    expect(matchCatalogFood("протеиновый шейк")).toBeNull();

    // 3 eggs preserve count when switching grade S2 -> S0
    const eggs3 = catalogItemFromRef(FOODS.find((f) => f.key === "egg")!, 130, "Яйца куриные (3 шт.)");
    const eggsS0 = applyVariantProfile(eggs3, "s0");
    expect(eggsS0.grams).toBe(186);

    // "творог 0%" is not reverted to 5%
    const cot5 = catalogItemFromRef(FOODS.find((f) => f.key === "cottage_5")!, 180);
    const recalcCot = demoRecalcItems([cot5], "творог 0%");
    expect(recalcCot.items[0].per_100g.fat_g).toBeLessThanOrEqual(1);

    // "нежирная свинина" switches to lean, never fatty!
    const pork = catalogItemFromRef(FOODS.find((f) => f.key === "ham_sliced")!, 40);
    const recalcLean = demoRecalcItems([pork], "нежирная свинина");
    expect(recalcLean.items[0].per_100g.fat_g).toBeLessThanOrEqual(8);

    // "3 хлебца" is never clamped down to 2 (15g)
    const threeCrisp = parseRecognition({ items: [{ name: "Хлебцы пшеничные", grams: 22.5, per_100g: { kcal: 318, protein_g: 10, fat_g: 2, carbs_g: 65, fiber_g: 0 }, confidence: 0.9 }] }, "estimated", { userComment: "3 хлебца" });
    expect(threeCrisp.items[0].grams).toBe(22.5);

    // Allergies filtering never falls back to chicken when all are excluded
    const none = suggestProteinBoosters(30, { allergies: "молоко, яйца, курица, индейка, рыба", disliked_foods: "" });
    expect(none).toEqual([]);
  });

  it("prevents breakfast from being suggested after lunch", () => {
    expect(suggestMealType(14, ["lunch"])).toBe("snack");
    expect(suggestMealType(14, [])).toBe("lunch");
    expect(suggestMealType(8, [])).toBe("breakfast");
    expect(suggestMealType(19, [])).toBe("dinner");
  });
});
