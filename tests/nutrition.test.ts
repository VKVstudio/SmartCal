import { describe, expect, it } from "vitest";
import { applyCaloriePolicy, atwaterKcal, scaleItem } from "../shared/nutrition";
import { parseRecognition, rescaleRecognitionItem } from "../shared/recognition";

describe("Atwater calorie policy", () => {
  it("overrides chicken leg 80g from 160 kcal to 136 kcal", () => {
    const parsed = parseRecognition({
      items: [
        {
          name: "Куриная голень",
          grams: 80,
          kcal: 160,
          protein_g: 16,
          fat_g: 8,
          carbs_g: 0,
          fiber_g: 0,
          confidence: 0.8,
        },
      ],
    });
    expect(parsed.items[0].kcal).toBe(136);
    expect(atwaterKcal(16, 8, 0, 0)).toBe(136);
    expect(parsed.items[0].per_100g.protein_g).toBeCloseTo(20, 1);
  });

  it("uses fiber-aware Atwater for beans and pear", () => {
    expect(atwaterKcal(8, 0.5, 20, 7)).toBe(Math.round(4 * 8 + 9 * 0.5 + 4 * 13 + 2 * 7));
    expect(atwaterKcal(0.4, 0.1, 15, 3.1)).toBe(Math.round(4 * 0.4 + 9 * 0.1 + 4 * 11.9 + 2 * 3.1));

    const beans = parseRecognition({
      items: [
        {
          name: "Фасоль",
          grams: 100,
          kcal: 140,
          protein_g: 8,
          fat_g: 0.5,
          carbs_g: 20,
          fiber_g: 7,
          per_100g: { kcal: 140, protein_g: 8, fat_g: 0.5, carbs_g: 20, fiber_g: 7 },
          source: "estimated",
          confidence: 0.7,
        },
      ],
    });
    expect(beans.items[0].kcal).toBe(atwaterKcal(8, 0.5, 20, 7));

    const pear = parseRecognition({
      items: [
        {
          name: "Груша",
          grams: 150,
          kcal: 120,
          protein_g: 0.6,
          fat_g: 0.2,
          carbs_g: 22.5,
          fiber_g: 4.7,
          per_100g: { kcal: 80, protein_g: 0.4, fat_g: 0.1, carbs_g: 15, fiber_g: 3.1 },
          source: "estimated",
          confidence: 0.7,
        },
      ],
    });
    expect(pear.items[0].fiber_g).toBeCloseTo(4.7, 1);
    expect(pear.items[0].kcal).toBe(atwaterKcal(pear.items[0].protein_g, pear.items[0].fat_g, pear.items[0].carbs_g, pear.items[0].fiber_g));
  });

  it("keeps label kcal and flags a >20% discrepancy", () => {
    const policy = applyCaloriePolicy({
      source: "label",
      kcal: 250,
      protein_g: 5,
      fat_g: 5,
      carbs_g: 10,
      fiber_g: 0,
    });
    expect(policy.kcal).toBe(250);
    expect(policy.kcal_warning).toBe(true);

    const parsed = parseRecognition({
      image_type: "nutrition_label",
      items: [
        {
          name: "Йогурт Sofya",
          grams: 100,
          kcal: 250,
          protein_g: 5,
          fat_g: 5,
          carbs_g: 10,
          fiber_g: 0,
          source: "label",
          per_100g: { kcal: 250, protein_g: 5, fat_g: 5, carbs_g: 10, fiber_g: 0 },
          confidence: 0.9,
        },
      ],
    });
    expect(parsed.items[0].kcal).toBe(250);
    expect(parsed.items[0].source).toBe("label");
    expect(parsed.items[0].kcal_warning).toBe(true);
  });

  it("rescales 30g → 45g from per_100g without rounding drift", () => {
    const parsed = parseRecognition({
      items: [
        {
          name: "Сыр",
          grams: 30,
          kcal: 31,
          protein_g: 1.5,
          fat_g: 0.6,
          carbs_g: 4.8,
          fiber_g: 0,
          per_100g: { kcal: 102, protein_g: 5, fat_g: 2, carbs_g: 16, fiber_g: 0 },
          source: "estimated",
          confidence: 0.8,
        },
      ],
    });
    const item = parsed.items[0];
    expect(item.kcal).toBe(31);
    const drifted = Math.round(item.kcal * (45 / 30));
    const scaled = rescaleRecognitionItem(item, 45);
    expect(scaled.grams).toBe(45);
    expect(scaled.kcal).toBe(46);
    expect(scaled.kcal).not.toBe(drifted);
    expect(scaleItem(item, 45).kcal).toBe(46);
  });
});
