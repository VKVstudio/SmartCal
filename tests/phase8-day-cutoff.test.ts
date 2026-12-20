import { describe, expect, it } from "vitest";
import { classifyMealTypeByRhythm, logicalTodayInTimeZone } from "../shared/nutrition";

describe("phase 8 waking day cutoff (sleep-to-sleep)", () => {
  it("keeps standard midnight boundary when dayCutoffHour = 0", () => {
    // 2026-12-20 22:30 UTC == 2026-12-21 02:30 Asia/Yerevan (UTC+4)
    const lateNight = new Date("2026-12-20T22:30:00Z");
    expect(logicalTodayInTimeZone("Asia/Yerevan", 0, lateNight)).toBe("2026-12-21");
  });

  it("assigns post-midnight meals before cutoff to previous waking day", () => {
    // 2026-12-20 22:30 UTC == 2026-12-21 02:30 Asia/Yerevan
    const at0230 = new Date("2026-12-20T22:30:00Z");
    expect(logicalTodayInTimeZone("Asia/Yerevan", 6, at0230)).toBe("2026-12-20");

    // 2026-12-21 01:59 UTC == 2026-12-21 05:59 Asia/Yerevan
    const at0559 = new Date("2026-12-21T01:59:00Z");
    expect(logicalTodayInTimeZone("Asia/Yerevan", 6, at0559)).toBe("2026-12-20");

    // 2026-12-21 02:00 UTC == 2026-12-21 06:00 Asia/Yerevan
    const at0600 = new Date("2026-12-21T02:00:00Z");
    expect(logicalTodayInTimeZone("Asia/Yerevan", 6, at0600)).toBe("2026-12-21");
  });

  it("supports half-hour cutoff (04:30 Asia/Yerevan)", () => {
    // 2026-12-21 00:29 UTC == 2026-12-21 04:29 Asia/Yerevan
    const at0429 = new Date("2026-12-21T00:29:00Z");
    expect(logicalTodayInTimeZone("Asia/Yerevan", 4, at0429, 30)).toBe("2026-12-20");

    // 2026-12-21 00:30 UTC == 2026-12-21 04:30 Asia/Yerevan
    const at0430 = new Date("2026-12-21T00:30:00Z");
    expect(logicalTodayInTimeZone("Asia/Yerevan", 4, at0430, 30)).toBe("2026-12-21");
  });

  it("classifies late-night meal at 01:30 as dinner when breakfast and lunch already exist", () => {
    const existing = [
      { eatenAtMs: Date.parse("2026-12-20T10:00:00Z"), meal_type: "breakfast" as const, kcal: 420 },
      { eatenAtMs: Date.parse("2026-12-20T15:30:00Z"), meal_type: "lunch" as const, kcal: 560 },
    ];
    expect(
      classifyMealTypeByRhythm({
        eatenAtMs: Date.parse("2026-12-20T21:30:00Z"), // 01:30 Yerevan next calendar day
        kcal: 450,
        existingMeals: existing,
      }),
    ).toBe("dinner");
  });
});
