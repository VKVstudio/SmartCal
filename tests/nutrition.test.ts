import { describe, expect, it } from "vitest";
import { applyCaloriePolicy, atwaterKcal, scaleItem } from "../shared/nutrition";
import { parseRecognition, rescaleRecognitionItem } from "../shared/recognition";

describe("Atwater 4-9-4 calorie policy", () => {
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

  it("enforces exact 4-9-4 for estimated items without drift", () => {
    const parsed = parseRecognition({
      items: [
        {
          name: "Домашний десерт",
          grams: 30,
          kcal: 144,
          protein_g: 1.7,
          fat_g: 6.9,
          carbs_g: 20.4,
          per_100g: { kcal: 480, protein_g: 5.67, fat_g: 23, carbs_g: 68, fiber_g: 0 },
          source: "estimated",
          confidence: 0.7,
        },
      ],
    });
    const item = parsed.items[0];
    // 4*1.7 + 9*6.9 + 4*20.4 = 6.8 + 62.1 + 81.6 = 150.5 -> 151 (never 144!)
    expect(item.kcal).toBe(atwaterKcal(item.protein_g, item.fat_g, item.carbs_g, 0));
    expect(item.kcal).toBe(151);
  });

  it("supports fiber-aware Atwater helper when fiber > 0", () => {
    expect(atwaterKcal(8, 0.5, 20, 7)).toBe(Math.round(4 * 8 + 9 * 0.5 + 4 * 13 + 2 * 7));
    expect(atwaterKcal(0.4, 0.1, 15, 3.1)).toBe(Math.round(4 * 0.4 + 9 * 0.1 + 4 * 11.9 + 2 * 3.1));
  });

  it("keeps label kcal and flags a >15% discrepancy", () => {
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
          name: "Домашний соус",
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
    const scaled = rescaleRecognitionItem(item, 45);
    expect(scaled.grams).toBe(45);
    expect(scaled.kcal).toBe(46);
    expect(scaleItem(item, 45).kcal).toBe(46);
  });
});
