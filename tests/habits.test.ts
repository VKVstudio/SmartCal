import { describe, expect, it } from "vitest";
import { computeHabits, newlyEarnedBadges, streakFrom } from "../shared/habits";

describe("habit loop", () => {
  it("counts streaks including yesterday if today is empty", () => {
    const dates = new Set(["2026-12-17", "2026-12-18"]);
    expect(streakFrom(dates, "2026-12-19")).toBe(2);
    dates.add("2026-12-19");
    expect(streakFrom(dates, "2026-12-19")).toBe(3);
  });

  it("builds daily missions and badges", () => {
    const habits = computeHabits(
      "2026-12-19",
      [
        {
          date: "2026-12-19",
          meals: 1,
          protein_g: 140,
          protein_target: 150,
          steps: 12000,
          steps_goal_min: 10000,
          workout_done: false,
          checkin_done: true,
        },
      ],
      [{ badge_key: "first_meal", earned_at: "2026-12-19" }],
    );
    expect(habits.ring.meals).toBe(true);
    expect(habits.ring.protein).toBe(true);
    expect(habits.missions.every((m) => m.done)).toBe(true);
    expect(habits.badges.find((b) => b.key === "first_meal")?.earned).toBe(true);
  });

  it("awards new badges once", () => {
    const keys = newlyEarnedBadges({
      mealsTotal: 1,
      photoMeals: 1,
      checkins: 1,
      workoutsDone: 1,
      loggingStreak: 7,
      proteinHitEver: true,
      stepsHitEver: true,
      already: new Set(["first_meal"]),
    });
    expect(keys).toContain("streak_7");
    expect(keys).not.toContain("first_meal");
  });
});
