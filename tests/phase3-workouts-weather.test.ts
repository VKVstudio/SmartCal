import { describe, expect, it } from "vitest";
import { demoWorkoutPlan, enforcePlanConstraints, type CoachContext } from "../shared/coach";
import { buildBreathingPlan, effectiveStepGoal, EXERCISES, filterSafeExercises, formatRuRange, splitWalkBlocks, walkStepsRange } from "../shared/exercises";
import { analyzeMedicalProfile } from "../shared/medical-rules";
import { isColdOrIcy, isHeatWarningTemp, summarizeWeather, weatherCacheKey } from "../shared/weather";

const baseProfile = {
  fitness_level: "beginner" as const,
  injuries: "",
  constraints_notes: "",
  equipment: "home_bodyweight" as const,
  preferred_pace: "gentle" as const,
  medical_notes: "",
  dietary_notes: "",
  allergies: "",
  disliked_foods: "",
  favorite_foods: "",
  preferred_cuisines: "",
  medical_conditions: "",
  delete_lab_source: true,
  updated_at: null,
};

function makeCtx(conditions: string, healthState: "calm" | "flare" = "calm"): CoachContext {
  return {
    displayName: "Тест",
    weekStart: "2026-12-21",
    kcalTarget: 1900,
    proteinTarget: 120,
    avgKcal: 1850,
    avgProtein: 115,
    weightTrendKg: 0,
    avgSteps: 7500,
    stepsGoalMin: 10000,
    stepsGoalMax: 20000,
    holidayMode: false,
    profile: { ...baseProfile, medical_conditions: conditions },
    checkin: null,
    recentFoods: [],
    loggedDays: 5,
    medicalFlags: conditions,
    medicalGuidance: analyzeMedicalProfile(conditions, "", "", healthState),
    healthState,
    venue: "home",
  };
}

describe("phase 3 deterministic safe workouts and weather", () => {
  it("computes walk step estimates and formats ranges with spaces", () => {
    const w20 = walkStepsRange(20);
    expect(w20.min).toBe(1500);
    expect(w20.max).toBe(1800);
    const w40 = walkStepsRange(40);
    expect(w40.min).toBe(3000);
    expect(w40.max).toBe(3600);
    expect(formatRuRange(10000, 20000).replace(/\u00A0/g, " ")).toBe("10 000–20 000");
  });

  it("calculates breathing plan total seconds deterministically", () => {
    const bp = buildBreathingPlan(4, 2, 6, 15);
    expect(bp.total_sec).toBe(180);
  });

  it("never emits placeholder 'Заменено ради безопасности' text", () => {
    const ctx = makeCtx("геморрой; рассеянный склероз", "flare");
    const unsafe = {
      week_start: "2026-12-21",
      title: "План",
      summary: "",
      days: [
        {
          date: "2026-12-21",
          weekday: "пн",
          focus: "Сила",
          sessions: [
            { key: "s1", title: "Тяжёлые приседания со штангой", kind: "strength" as const, duration_min: 30, notes: "" },
            { key: "s2", title: "Заменено ради безопасности", kind: "walk" as const, duration_min: 20, notes: "" },
          ],
        },
      ],
    };
    const safe = enforcePlanConstraints(unsafe, ctx);
    const allText = safe.days.flatMap((d) => d.sessions).map((s) => `${s.title} ${s.notes}`).join(" ");
    expect(allText).not.toMatch(/заменено ради безопасности/i);
    expect(allText).not.toMatch(/приседания|штангой/i);
    expect(safe.days[0].sessions[0].exercise_id).toBeTruthy();
  });

  it("builds unique safe exercises across the week from catalog", () => {
    expect(EXERCISES.length).toBeGreaterThanOrEqual(25);
    const ctx = makeCtx("гастродуоденит, дгр, сдст", "flare");
    const safeIds = new Set(filterSafeExercises(ctx.medicalGuidance?.flags, "home").map((e) => e.id));
    expect(safeIds.has("chair_squat_controlled")).toBe(false);
    expect(safeIds.has("seated_cat_cow")).toBe(false);

    const demo = demoWorkoutPlan(ctx);
    expect(demo.days).toHaveLength(7);
    const allText = demo.days.flatMap((d) => d.sessions).map((s) => `${s.title} ${s.notes}`).join(" ");
    expect(allText).not.toMatch(/заменено ради безопасности/i);
  });

  it("handles weather thresholds: heat warnings only >= 22 C and cold/icy detection", () => {
    expect(weatherCacheKey(40.1792, 44.4991)).toBe("40.2,44.5");
    expect(isHeatWarningTemp(21.5, 21.8)).toBe(false);
    expect(isHeatWarningTemp(22, 22)).toBe(true);
    expect(isColdOrIcy(0, 1)).toBe(true);
    expect(isColdOrIcy(73, 5)).toBe(true);
    expect(isColdOrIcy(0, 15)).toBe(false);

    const mild = summarizeWeather(
      { temp_c: 18, feels_like_c: 18, humidity_pct: 45, weather_code: 1, wind_kmh: 6, fetched_at: "2026-12-21T00:00:00Z" },
      true,
    );
    expect(mild.heatWarning).toBe(false);
    expect(mild.coldOrIcy).toBe(false);

    const hot = summarizeWeather(
      { temp_c: 26, feels_like_c: 27, humidity_pct: 60, weather_code: 0, wind_kmh: 5, fetched_at: "2026-12-21T00:00:00Z" },
      true,
    );
    expect(hot.heatWarning).toBe(true);
    expect(hot.tip).toMatch(/перегрев/i);
  });

  it("splits daily walking into realistic blocks and keeps steps_hint synced with duration_min", () => {
    const gentle6000 = splitWalkBlocks(6000, { gentle: true });
    expect(gentle6000).toEqual([30, 30]);

    const flareBlocks = splitWalkBlocks(7000, { flare: true });
    expect(flareBlocks).toEqual([15, 15]);

    const flareGoal = effectiveStepGoal(6000, 9000, "flare");
    expect(flareGoal.isFlare).toBe(true);
    expect(flareGoal.min).toBe(3000);
    expect(flareGoal.max).toBe(5000);

    const calmGoal = effectiveStepGoal(6000, 9000, "calm");
    expect(calmGoal.isFlare).toBe(false);
    expect(calmGoal.min).toBe(6000);
    expect(calmGoal.max).toBe(9000);

    const ctx = { ...makeCtx("рассеянный склероз", "calm"), stepsGoalMin: 6000, stepsGoalMax: 9000 };
    const plan = demoWorkoutPlan(ctx);
    const walkSessions = plan.days.flatMap((d) => d.sessions).filter((s) => s.kind === "walk");
    expect(walkSessions.length).toBeGreaterThanOrEqual(7);
    for (const s of walkSessions) {
      expect(s.steps_hint).toBe(walkStepsRange(s.duration_min).label);
    }
    const splitWalkDay = plan.days[2].sessions.filter((s) => s.kind === "walk");
    expect(splitWalkDay.length).toBe(2);
    expect(splitWalkDay[0].title).toBe("Прогулка, блок 1 из 2");
    expect(splitWalkDay[1].title).toBe("Прогулка, блок 2 из 2");
    expect(new Set(splitWalkDay.map((s) => s.id)).size).toBe(2);
  });
});
