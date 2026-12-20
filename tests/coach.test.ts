import { describe, expect, it } from "vitest";
import {
  buildTodayAdaptation,
  demoWorkoutPlan,
  mondayOf,
  needsRecovery,
  parseWorkoutPlan,
  PLAN_SYSTEM_PROMPT,
  planUserPrompt,
} from "../shared/coach";
import { demoRecognizeText } from "../shared/demo";

const base = {
  displayName: "Valerii",
  weekStart: "2026-12-14",
  kcalTarget: 1950,
  proteinTarget: 150,
  avgKcal: 1800,
  avgProtein: 140,
  weightTrendKg: -0.4,
  avgSteps: 9000,
  stepsGoalMin: 10000,
  stepsGoalMax: 20000,
  holidayMode: false,
  profile: {
    fitness_level: "beginner" as const,
    injuries: "колени",
    constraints_notes: "",
    equipment: "walking_only" as const,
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
  },
  checkin: null,
  recentFoods: ["борщ"],
  loggedDays: 5,
};

describe("coach and demo food", () => {
  it("parses CIS phrases locally", () => {
    const result = demoRecognizeText("съел две хинкалины и лаваш");
    expect(result.items.map((i) => i.name)).toEqual(expect.arrayContaining(["Хинкали", "Лаваш тонкий"]));
    expect(result.items.find((i) => i.name === "Хинкали")?.grams).toBe(160);
  });

  it("builds a walking week and separates today adaptation when energy is low", () => {
    expect(mondayOf("2026-12-19")).toBe("2026-12-14");
    const plan = demoWorkoutPlan(base);
    expect(plan.days).toHaveLength(7);
    expect(plan.days.every((d) => d.sessions.every((s) => s.kind !== "strength"))).toBe(true);
    const tired = { ...base, checkin: { date: "2026-12-19", energy: 2, mood: 2, sleep_hours: 5, sleep_quality: 2, soreness: 4, notes: "" } };
    expect(needsRecovery(tired)).toBe(true);
    expect(buildTodayAdaptation(tired.checkin, tired.stepsGoalMin)).toMatch(/сон 5 ч/i);
  });

  it("normalizes model plan JSON", () => {
    const plan = parseWorkoutPlan({ title: "План", days: [{ sessions: [{ title: "Ходьба", kind: "walk", duration_min: 30 }] }] }, "2026-12-14");
    expect(plan.days).toHaveLength(7);
    expect(plan.days[0].sessions[0].title).toBe("Ходьба");
  });

  it("includes medical conditions and markers in workout plan prompts and demo plan", () => {
    const medicalFlags = "гипертония; ферритин: 9 мкг/л (ниже нормы)";
    const ctx = {
      ...base,
      profile: { ...base.profile, equipment: "home_bodyweight" as const, preferred_pace: "steady" as const, injuries: "" },
      medicalFlags,
    };
    const prompt = planUserPrompt(ctx);
    expect(prompt).toContain("Заболевания, состояния и медпоказатели");
    expect(prompt).toContain(medicalFlags);
    expect(PLAN_SYSTEM_PROMPT).toContain("заболевания");
    expect(PLAN_SYSTEM_PROMPT).toContain("Не ставь диагнозы");

    const plan = demoWorkoutPlan(ctx);
    const strength = plan.days.flatMap((d) => d.sessions).find((s) => s.kind === "strength");
    expect(strength?.notes).toMatch(/без задержки дыхания и натуживания/i);
    const firstWalk = plan.days[0].sessions[0];
    expect(firstWalk.duration_min).toBeLessThanOrEqual(30);
    expect(firstWalk.duration_min).toBeGreaterThanOrEqual(15);
  });
});
