import { describe, expect, it } from "vitest";
import { suggestTopUps } from "../shared/foods";
import { analyzeMedicalProfile } from "../shared/medical-rules";
import { calculateMifflinTargets, energyDensity, formatGoalTargetSummary, proteinDensity, rollingAvg7 } from "../shared/nutrition";
import { sanitizeRussianText } from "../shared/sanitize";
import { buildDayCoachPrompt, buildWorkoutPlannerPrompt } from "../shared/context";

describe("phase 2 prompts, health states, goals, nutrition metrics", () => {
  it("distinguishes calm vs flare state in medical rules", () => {
    const hemoCalm = analyzeMedicalProfile("геморрой в ремиссии", "", "", "calm");
    expect(hemoCalm.flags.flareMode).toBe(false);
    expect(hemoCalm.flags.noValsalva).toBe(false);
    expect(hemoCalm.flags.noStraining).toBe(false);
    expect(hemoCalm.flags.noAxialLoad).toBe(false);
    expect(hemoCalm.flags.noDeepSquatDeadlift).toBe(false);
    expect(hemoCalm.flags.noSaddle).toBe(false);

    const hemoFlare = analyzeMedicalProfile("геморрой в ремиссии", "", "", "flare");
    expect(hemoFlare.flags.flareMode).toBe(true);
    expect(hemoFlare.flags.noValsalva).toBe(true);
    expect(hemoFlare.flags.noStraining).toBe(true);
    expect(hemoFlare.flags.noAxialLoad).toBe(true);
    expect(hemoFlare.flags.noDeepSquatDeadlift).toBe(true);
    expect(hemoFlare.flags.noSaddle).toBe(true);

    const gi = analyzeMedicalProfile("гастродуоденит, дгр; джвп, дсо; сибр; сдст", "", "", "flare");
    expect(gi.flags.postMealPause).toBe(true);
    expect(gi.flags.noHeadDown).toBe(true);
    expect(gi.flags.noAbdominalCompression).toBe(true);
    expect(gi.flags.regularFractionalMeals).toBe(true);
    expect(gi.flags.fatNotZero).toBe(true);
    expect(gi.flags.gentleFiber).toBe(true);
    expect(gi.flags.noHyperextension).toBe(true);
    expect(gi.flags.noImpact).toBe(true);
    expect(gi.flags.noEndRangeStretch).toBe(true);

    const ms = analyzeMedicalProfile("рассеянный склероз", "", "", "calm");
    expect(ms.flags.heatSensitive).toBe(true);
    expect(ms.flags.fatigable).toBe(true);
    expect(ms.flags.noOverheating).toBe(true);

    const msRemissionCalm = analyzeMedicalProfile("рассеянный склероз, полная клиническая ремиссия", "", "", "calm");
    expect(msRemissionCalm.flags.heatSensitive).toBe(true);
    expect(msRemissionCalm.flags.noOverheating).toBe(false);
    expect(msRemissionCalm.flags.fatigable).toBe(false);
    expect(msRemissionCalm.flags.flareMode).toBe(false);

    const msRemissionFlare = analyzeMedicalProfile("рассеянный склероз, полная клиническая ремиссия", "", "", "flare");
    expect(msRemissionFlare.flags.noOverheating).toBe(true);
    expect(msRemissionFlare.flags.fatigable).toBe(true);
    expect(msRemissionFlare.flags.flareMode).toBe(true);
  });

  it("filters top-ups when fat remaining < 5g and never writes 0 g fat", () => {
    const res = suggestTopUps(
      { kcal: 220, protein_g: 26, fat_g: 3, carbs_g: 20 },
      "lose",
      {},
      null,
      "calm",
    );
    expect(res.title).toBe("Чем добрать белок");
    expect(res.items.length).toBeGreaterThan(0);
    expect(res.items.some((i) => /яйца/i.test(i.name))).toBe(false);
    expect(res.items.every((i) => i.fat_g <= 4.5)).toBe(true);
    const lowFatItem = res.items.find((i) => i.fat_g < 1);
    expect(lowFatItem?.fat_label).toBe("меньше 1 г");

    const gain = suggestTopUps(
      { kcal: 500, protein_g: 30, fat_g: 3, carbs_g: 60 },
      "gain",
      {},
      null,
      "calm",
    );
    expect(gain.title).toBe("Чем добрать калории и белок");
  });

  it("calculates energy density, protein density, rollingAvg7, and health goal mode", () => {
    expect(energyDensity(250, 200)).toBe(125);
    expect(energyDensity(100, 0)).toBe(0);
    expect(proteinDensity(30, 150)).toBe(20);
    expect(proteinDensity(10, 0)).toBe(0);
    expect(rollingAvg7([1800, 2000, null, 2200, 0])).toBe(2000);
    expect(rollingAvg7([null, 0])).toBeNull();

    const health = calculateMifflinTargets({
      sex: "female",
      age: 30,
      height_cm: 168,
      weight_kg: 62,
      activity_level: "light",
      goal_mode: "health",
    });
    expect(health.kcal_target).toBe(health.maintenance_kcal);
  });

  it("sanitizes em-dash, typos, and leaked field names", () => {
    const cleaned = sanitizeRussianText("План на утреней прогулке — держи protein_g в норме.");
    expect(cleaned).not.toContain("—");
    expect(cleaned).not.toContain("protein_g");
    expect(cleaned).toContain("утренней");
  });

  it("builds day coach prompt with goal mode, health state, and precomputed densities", () => {
    const prompt = buildDayCoachPrompt({
      timeNow: "19:30",
      goalMode: "health",
      healthState: "flare",
      kcalTarget: 1900,
      proteinTarget: 100,
      fatTarget: 60,
      carbsTarget: 230,
      eatenKcal: 1200,
      eatenProtein: 60,
      eatenFat: 40,
      eatenCarbs: 150,
      remainingKcal: 700,
      remainingProtein: 40,
      remainingFat: 20,
      remainingCarbs: 80,
      eatenGrams: 1000,
      avgKcal7d: 1850,
      avgProtein7d: 96,
      eatenList: "завтрак: овсянка 200 г",
      steps: 5400,
      stepsGoalMin: 7000,
      stepsGoalMax: 10000,
      waterMl: 1200,
      waterGoalMl: 2000,
      holidayMode: false,
      maintenanceKcal: 1900,
      allergies: "",
      dislikedFoods: "",
      favoriteFoods: "",
      cuisines: "",
      medicalFlags: "",
      cycleNote: "",
      checkin: "энергия 3/5",
      workoutToday: "прогулка",
    });
    expect(prompt).toContain("здоровье и энергия");
    expect(prompt).toContain("обострение");
    expect(prompt).toContain("Энергоплотность рациона сегодня: 120 ккал/100 г");
    expect(prompt).toContain("Среднее за 7 дней: 1850 ккал и 96 г белка");
  });

  it("calculates concrete weight-loss pace, clamps unsafe deadlines, and reacts to low ferritin", () => {
    const valeriiPlan = calculateMifflinTargets({
      sex: "male",
      age: 41,
      height_cm: 178,
      weight_kg: 105,
      activity_level: "sedentary",
      goal_mode: "lose",
      target_weight_kg: 95,
      target_months: 4.5,
      medical_flags: { heatSensitive: true, noValsalva: true },
      health_state: "calm",
    });
    expect(valeriiPlan.maintenance_kcal).toBeGreaterThanOrEqual(2500);
    expect(valeriiPlan.kcal_target).toBeGreaterThanOrEqual(1950);
    expect(valeriiPlan.kcal_target).toBeLessThanOrEqual(2060);
    expect(valeriiPlan.daily_delta_kcal).toBeLessThanOrEqual(-500);
    expect(valeriiPlan.daily_delta_kcal).toBeGreaterThanOrEqual(-600);
    expect(valeriiPlan.pace_warning).toBeNull();
    expect(valeriiPlan.recommended_steps_min).toBe(7000);
    expect(valeriiPlan.recommended_steps_max).toBe(10000);
    expect(valeriiPlan.health_adjustments.some((a) => a.includes("+200 мл"))).toBe(true);
    expect(formatGoalTargetSummary({ goalMode: "lose", currentWeightKg: 105, targetWeightKg: 95, targetMonths: 4.5 })).toContain("105 → 95 кг");

    const valeriiFlarePlan = calculateMifflinTargets({
      sex: "male",
      age: 41,
      height_cm: 178,
      weight_kg: 105,
      activity_level: "sedentary",
      goal_mode: "lose",
      target_weight_kg: 95,
      target_months: 4.5,
      medical_flags: { heatSensitive: true, noValsalva: true },
      health_state: "flare",
    });
    expect(valeriiFlarePlan.recommended_steps_min).toBe(3500);
    expect(valeriiFlarePlan.recommended_steps_max).toBe(6000);

    const tooFast = calculateMifflinTargets({
      sex: "male",
      age: 41,
      height_cm: 178,
      weight_kg: 105,
      activity_level: "sedentary",
      goal_mode: "lose",
      target_weight_kg: 95,
      target_months: 1,
    });
    expect(tooFast.pace_warning).toBeTruthy();
    expect(tooFast.realistic_months).toBeGreaterThan(2);

    const ironMed = analyzeMedicalProfile("", "", "Ферритин: 28 мкг/л (low)", "calm");
    expect(ironMed.flags.ironDeficiency).toBe(true);
    expect(ironMed.profiles.some((p) => p.id === "iron_deficiency")).toBe(true);

    const ironCalc = calculateMifflinTargets({
      sex: "female",
      age: 34,
      height_cm: 165,
      weight_kg: 68,
      activity_level: "light",
      goal_mode: "lose",
      target_weight_kg: 60,
      target_months: 2.5,
      medical_flags: ironMed.flags,
      health_state: "calm",
    });
    expect(ironCalc.maintenance_kcal - ironCalc.kcal_target).toBeLessThanOrEqual(380);
    expect(ironCalc.protein_g).toBeGreaterThanOrEqual(90);
    expect(ironCalc.recommended_steps_max).toBeLessThanOrEqual(8500);
    expect(ironCalc.health_adjustments.some((a) => /ферритин/i.test(a))).toBe(true);
  });

  it("couples 7d carbs/fat/water targets and training profile across workout and day coach prompts", () => {
    const workoutPrompt = buildWorkoutPlannerPrompt({
      weekStart: "2026-12-21",
      goalMode: "lose",
      healthState: "calm",
      venue: "gym",
      trainingFocus: "glutes_legs",
      stepsGoalMin: 7000,
      stepsGoalMax: 10000,
      kcalTarget: 2050,
      proteinTarget: 150,
      fatTarget: 65,
      carbsTarget: 215,
      waterGoalMl: 2500,
      avgKcal7d: 2180,
      avgProtein7d: 138,
      avgFat7d: 72,
      avgCarbs7d: 245,
      avgWaterMl7d: 1700,
      avgSteps: 6400,
      weightTrendKg: -0.2,
      checkin: null,
      profile: { equipment: "gym", fitness_level: "intermediate", preferred_pace: "moderate", training_focus: "glutes_legs" },
    });
    expect(workoutPrompt).toContain("Ягодицы и ноги");
    expect(workoutPrompt).toContain("2050 ккал");
    expect(workoutPrompt).toContain("У 215 г");
    expect(workoutPrompt).toContain("вода 2500 мл");
    expect(workoutPrompt).toContain("Ж 72 г");
    expect(workoutPrompt).toContain("У 245 г");
    expect(workoutPrompt).toContain("вода 1700 мл");

    const coachPrompt = buildDayCoachPrompt({
      timeNow: "17:40",
      goalMode: "lose",
      healthState: "calm",
      kcalTarget: 2050,
      proteinTarget: 150,
      fatTarget: 65,
      carbsTarget: 215,
      eatenKcal: 1600,
      eatenProtein: 95,
      eatenFat: 55,
      eatenCarbs: 185,
      carbsToday: 185,
      fatToday: 55,
      remainingKcal: 450,
      remainingProtein: 55,
      remainingFat: 10,
      remainingCarbs: 30,
      avgKcal7d: 2100,
      avgProtein7d: 140,
      avgFat7d: 68,
      avgCarbs7d: 230,
      eatenList: "обед: гречка 200 г",
      steps: 4200,
      stepsGoalMin: 7000,
      stepsGoalMax: 10000,
      waterMl: 1100,
      waterGoalMl: 2500,
      holidayMode: false,
      maintenanceKcal: 2600,
      allergies: "",
      dislikedFoods: "",
      favoriteFoods: "",
      cuisines: "",
      medicalFlags: "",
      cycleNote: "",
      checkin: "энергия 4/5",
      workoutToday: "Ноги и ягодицы",
      venue: "gym",
      equipment: "gym",
      fitnessLevel: "intermediate",
      preferredPace: "moderate",
      trainingFocus: "glutes_legs",
    });
    expect(coachPrompt).toContain("У 185 г");
    expect(coachPrompt).toContain("Вода сегодня: 1100 / 2500 мл");
    expect(coachPrompt).toContain("углеводы 230 г");
    expect(coachPrompt).toContain("площадка gym");
    expect(coachPrompt).toContain("инвентарь тренажёрный зал");
    expect(coachPrompt).toContain("фокус Ягодицы и ноги");
  });
});
