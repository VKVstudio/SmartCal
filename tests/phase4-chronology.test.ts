import { describe, expect, it } from "vitest";
import { classifyMealTypeByRhythm } from "../shared/nutrition";

describe("phase 4 rhythm-based meal chronology", () => {
  const base = Date.UTC(2026, 11, 21, 10, 0, 0);
  const min = (m: number) => base + m * 60_000;

  it("classifies first substantial meal >= 200 kcal as breakfast even at noon", () => {
    expect(
      classifyMealTypeByRhythm({
        eatenAtMs: Date.UTC(2026, 11, 21, 13, 0, 0),
        kcal: 350,
        existingMeals: [],
      }),
    ).toBe("breakfast");
  });

  it("classifies light start < 200 kcal as snack", () => {
    expect(
      classifyMealTypeByRhythm({
        eatenAtMs: min(0),
        kcal: 120,
        existingMeals: [],
      }),
    ).toBe("snack");
  });

  it("classifies follow-up within 120 min as second_breakfast or snack", () => {
    const existing = [{ eatenAtMs: min(0), meal_type: "breakfast" as const, kcal: 380 }];
    expect(
      classifyMealTypeByRhythm({
        eatenAtMs: min(90),
        kcal: 260,
        existingMeals: existing,
      }),
    ).toBe("second_breakfast");
    expect(
      classifyMealTypeByRhythm({
        eatenAtMs: min(60),
        kcal: 140,
        existingMeals: existing,
      }),
    ).toBe("snack");
  });

  it("progresses to lunch and dinner on subsequent larger meals", () => {
    const afterBreakfast = [{ eatenAtMs: min(0), meal_type: "breakfast" as const, kcal: 400 }];
    expect(
      classifyMealTypeByRhythm({
        eatenAtMs: min(240),
        kcal: 550,
        existingMeals: afterBreakfast,
      }),
    ).toBe("lunch");

    const afterLunch = [...afterBreakfast, { eatenAtMs: min(240), meal_type: "lunch" as const, kcal: 550 }];
    expect(
      classifyMealTypeByRhythm({
        eatenAtMs: min(480),
        kcal: 480,
        existingMeals: afterLunch,
      }),
    ).toBe("dinner");
  });
});
