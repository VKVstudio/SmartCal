import { describe, expect, it } from "vitest";
import { buildTodayAdaptation, demoWorkoutPlan, enforcePlanConstraints, type CoachContext } from "../shared/coach";
import { modelChainFor } from "../functions/lib/env";
import { findStrayEnglishWords } from "../shared/sanitize";

const baseCtx: CoachContext = {
  displayName: "Valerii",
  weekStart: "2026-12-14",
  kcalTarget: 1950,
  proteinTarget: 150,
  avgKcal: 1850,
  avgProtein: 138,
  weightTrendKg: -0.4,
  avgSteps: 11200,
  stepsGoalMin: 10000,
  stepsGoalMax: 20000,
  holidayMode: false,
  profile: {
    fitness_level: "beginner",
    injuries: "",
    constraints_notes: "",
    equipment: "walking_only",
    preferred_pace: "gentle",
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
  checkin: { date: "2026-12-20", energy: 2, mood: 2, sleep_hours: 5, sleep_quality: 2, soreness: 4, notes: "" },
  recentFoods: ["Творог", "Омлет"],
  loggedDays: 5,
};

describe("Workouts constraints & OpenRouter model routing", () => {
  it("never inserts strength sessions when walking_only is selected", () => {
    const plan = demoWorkoutPlan(baseCtx);
    const allSessions = plan.days.flatMap((d) => d.sessions);
    expect(allSessions.some((s) => s.kind === "strength")).toBe(false);
    expect(plan.summary).toContain("10\u00a0000–20\u00a0000");

    // Also strips LLM-injected strength circles
    const polluted = {
      ...plan,
      days: plan.days.map((d, i) =>
        i === 1 ? { ...d, sessions: [{ key: "str", title: "Силовой круг с гантелями", kind: "strength" as const, duration_min: 30, notes: "gentle Mobility" }] } : d,
      ),
    };
    const cleaned = enforcePlanConstraints(polluted, baseCtx);
    expect(cleaned.days[1].sessions.some((s) => s.kind === "strength")).toBe(false);
  });

  it("keeps today check-in sleep/soreness out of weekday cards and puts it in today_adaptation", () => {
    const plan = demoWorkoutPlan(baseCtx);
    const weekdayText = plan.days.map((d) => d.sessions.map((s) => `${s.title} ${s.notes}`).join(" ")).join(" ");
    expect(weekdayText).not.toMatch(/сон\s+5|крепатура\s+4/i);
    expect(findStrayEnglishWords(`${plan.title} ${plan.summary} ${weekdayText}`)).toEqual([]);

    const adapt = buildTodayAdaptation(baseCtx.checkin, baseCtx.stepsGoalMin);
    expect(adapt).toMatch(/сон 5 ч/i);
    expect(adapt).toMatch(/усталость мышц 4\/5/i);
  });

  it("routes separate env models per task (vision / text / recalc)", () => {
    const env = {
      DB: {} as D1Database,
      VISION_MODEL: "vision/custom",
      TEXT_MODEL: "text/custom",
      FAST_RECALC_MODEL: "fast/recalc",
      FALLBACK_MODEL: "fb/1",
      FALLBACK_MODEL_2: "fb/2",
    };
    expect(modelChainFor(env, "vision")[0]).toBe("vision/custom");
    expect(modelChainFor(env, "text")[0]).toBe("text/custom");
    expect(modelChainFor(env, "recalc")[0]).toBe("fast/recalc");
  });
});
