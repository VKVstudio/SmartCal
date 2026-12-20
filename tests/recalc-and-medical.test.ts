import { describe, expect, it } from "vitest";
import { demoRecalcItems, demoRecognizePhoto } from "../shared/demo";
import { proteinHit } from "../shared/habits";
import { calculateMifflinTargets } from "../shared/nutrition";

describe("Fast text recalc without re-sending photo", () => {
  it("applies lean pork, cheese 10g, and no-oil tweaks cleanly", () => {
    const initial = demoRecognizePhoto("");
    const recalc = demoRecalcItems(initial.items, "свинина без жира, сыра всего 10 г, жарил без масла");
    const cheese = recalc.items.find((it) => /сыр|моцарелл/i.test(it.name));
    expect(cheese?.grams).toBe(10);
    expect(recalc.items.some((it) => /масло/i.test(it.name))).toBe(false);
    expect(recalc.total.kcal).toBeGreaterThanOrEqual(220);
    expect(recalc.total.kcal).toBeLessThanOrEqual(290);
  });

  it("supports eaten fraction 50% and adding oil", () => {
    const initial = demoRecognizePhoto("");
    const half = demoRecalcItems(initial.items, "съел половину");
    expect(half.total.kcal).toBeLessThan(initial.total.kcal * 0.56);
    expect(half.total.kcal).toBeGreaterThan(initial.total.kcal * 0.44);

    const withOil = demoRecalcItems(initial.items, "+1 ч. л. масла");
    expect(withOil.items.some((it) => /масло/i.test(it.name))).toBe(true);
    expect(withOil.total.kcal).toBeGreaterThan(initial.total.kcal + 35);
  });
});

describe("Mifflin-St Jeor & protein streak threshold", () => {
  it("calculates sensible targets for male (105kg/178cm) and female (58kg/166cm)", () => {
    const male = calculateMifflinTargets({
      sex: "male",
      age: 41,
      height_cm: 178,
      weight_kg: 105,
      activity_level: "sedentary",
      goal_mode: "lose",
    });
    expect(male.kcal_target).toBeGreaterThan(1750);
    expect(male.kcal_target).toBeLessThan(2200);
    expect(male.protein_g).toBeGreaterThan(135);

    const female = calculateMifflinTargets({
      sex: "female",
      age: 30,
      height_cm: 166,
      weight_kg: 58,
      activity_level: "light",
      goal_mode: "maintain",
    });
    expect(female.kcal_target).toBeGreaterThan(1600);
    expect(female.kcal_target).toBeLessThan(2050);
  });

  it("counts >=85% protein target toward streak", () => {
    expect(proteinHit(128, 150)).toBe(true); // 85.3%
    expect(proteinHit(147, 150)).toBe(true); // missing 3g never breaks streak!
    expect(proteinHit(100, 150)).toBe(false);
  });
});
