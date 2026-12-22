import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { demoWorkoutPlan, enforcePlanConstraints, parseWorkoutPlan, type CoachContext } from "../shared/coach";
import { buildWorkoutPlannerPrompt } from "../shared/context";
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

  it("builds 3-day athletic strength split for healthy gym/gain users", () => {
    const ctx: CoachContext = {
      ...makeCtx("", "calm"),
      goalMode: "gain",
      venue: "gym",
      stepsGoalMin: 7000,
      stepsGoalMax: 9000,
      profile: {
        ...baseProfile,
        equipment: "gym",
        fitness_level: "intermediate",
        preferred_pace: "moderate",
      },
    };
    const plan = demoWorkoutPlan(ctx);
    expect(plan.title).toBe("Силовая неделя и прогрессия");
    expect(plan.days).toHaveLength(7);
    expect(plan.days[0].sessions.filter((s) => s.kind === "strength")).toHaveLength(5);
    expect(plan.days[2].sessions.filter((s) => s.kind === "strength")).toHaveLength(5);
    expect(plan.days[4].sessions.filter((s) => s.kind === "strength")).toHaveLength(5);
    const allIds = plan.days.flatMap((d) => d.sessions).map((s) => s.exercise_id).filter(Boolean);
    expect(allIds.some((id) => EXERCISES.find((e) => e.id === id)?.level === "athletic")).toBe(true);

    const steadyPlan = demoWorkoutPlan({
      ...ctx,
      profile: { ...ctx.profile, preferred_pace: "steady" },
    });
    expect(steadyPlan.days[0].sessions.filter((s) => s.kind === "strength")).toHaveLength(6);
    expect(steadyPlan.days[2].sessions.filter((s) => s.kind === "strength")).toHaveLength(6);
    expect(steadyPlan.days[4].sessions.filter((s) => s.kind === "strength")).toHaveLength(6);
  });

  it("enforces shoulder-injury protection even when medical_conditions is empty and healthState is calm", () => {
    const injuryText = "недавно травмировал плечо на карате, возможно перелом";
    const ctx: CoachContext = {
      ...makeCtx("", "calm"),
      venue: "gym",
      stepsGoalMin: 7000,
      stepsGoalMax: 9000,
      medicalGuidance: undefined,
      profile: {
        ...baseProfile,
        equipment: "gym",
        fitness_level: "intermediate",
        preferred_pace: "moderate",
        injuries: injuryText,
      },
    };
    const plan = demoWorkoutPlan(ctx);
    expect(plan.title).toBe("Силовая неделя: ноги, кор и баланс");
    const allText = `${plan.title} ${plan.summary} ${plan.days.map((d) => d.focus).join(" ")} ${plan.days.flatMap((d) => d.sessions).map((s) => `${s.title} ${s.notes}`).join(" ")}`;
    expect(allText).not.toMatch(/травм|защита плеча/iu);
    expect(allText).not.toMatch(/жим\p{L}*\s+над\s+голов|армейск|брусь|отжиман\p{L}*\s+(?:от\s+пола|уголком)|подтягиван|жим\s+л[её]жа|тяга\s+верхн/iu);
    const allIds = new Set(plan.days.flatMap((d) => d.sessions).map((s) => s.exercise_id));
    expect(allIds.has("band_external_rotation")).toBe(true);
    expect(allIds.has("scapula_squeeze")).toBe(true);
    expect(allIds.has("gym_pallof_press") || allIds.has("core_deadbug_controlled")).toBe(true);
    expect(allIds.has("gym_overhead_db_press")).toBe(false);
    expect(allIds.has("gym_lat_pulldown")).toBe(false);
    expect(allIds.has("home_bench_dips")).toBe(false);
    expect(allIds.has("home_pushup_full")).toBe(false);

    const unsafe = {
      week_start: "2026-12-21",
      title: "План",
      summary: "",
      days: [
        {
          date: "2026-12-21",
          weekday: "пн",
          focus: "Верх",
          sessions: [
            { key: "s1", exercise_id: "gym_overhead_db_press", title: "Жим гантелей сидя над головой", kind: "strength" as const, duration_min: 15, notes: "" },
            { key: "s2", exercise_id: "home_bench_dips", title: "Обратные отжимания от скамьи", kind: "strength" as const, duration_min: 12, notes: "" },
            { key: "s3", title: "Отжимания от пола", kind: "strength" as const, duration_min: 10, notes: "" },
          ],
        },
      ],
    };
    const safe = enforcePlanConstraints(unsafe, ctx);
    const safeText = safe.days.flatMap((d) => d.sessions).map((s) => `${s.title} ${s.notes}`).join(" ");
    expect(safeText).not.toMatch(/над головой|брусь|отжимания от пола|обратные отжимания/iu);
    expect(safe.days[0].sessions.every((s) => s.exercise_id !== "gym_overhead_db_press" && s.exercise_id !== "home_bench_dips")).toBe(true);
  });

  it("gives safe gym split in calm remission and restricts safely without athletic exercises in flare", () => {
    const valeriiCalmCtx: CoachContext = {
      ...makeCtx("рассеянный склероз в ремиссии; геморрой III стадии", "calm"),
      venue: "gym",
      profile: {
        ...baseProfile,
        medical_conditions: "рассеянный склероз в ремиссии; геморрой III стадии",
        equipment: "gym",
        fitness_level: "intermediate",
        preferred_pace: "steady",
      },
    };
    const annaCalmCtx: CoachContext = {
      ...makeCtx("гастродуоденит, дгр, дсо, сдст", "calm"),
      venue: "gym",
      profile: {
        ...baseProfile,
        medical_conditions: "гастродуоденит, дгр, дсо, сдст",
        equipment: "gym",
        fitness_level: "intermediate",
        preferred_pace: "steady",
      },
    };

    const valeriiCalmPlan = demoWorkoutPlan(valeriiCalmCtx);
    expect(valeriiCalmPlan.title).toBe("Силовая неделя и прогрессия");
    expect(valeriiCalmPlan.days[0].sessions.filter((s) => s.kind === "strength")).toHaveLength(6);

    const annaCalmPlan = demoWorkoutPlan(annaCalmCtx);
    expect(annaCalmPlan.title).toBe("Силовая неделя: ягодицы, верх тела и кор");
    for (const s of annaCalmPlan.days.flatMap((d) => d.sessions)) {
      const ex = EXERCISES.find((e) => e.id === s.exercise_id);
      if (ex && annaCalmCtx.medicalGuidance) {
        for (const cf of ex.contraFlags) {
          expect(annaCalmCtx.medicalGuidance.flags[cf]).toBe(false);
        }
      }
    }

    const valeriiFlareCtx = {
      ...valeriiCalmCtx,
      healthState: "flare" as const,
      medicalGuidance: analyzeMedicalProfile("рассеянный склероз; геморрой III стадии", "", "", "flare"),
    };
    const annaFlareCtx = {
      ...annaCalmCtx,
      healthState: "flare" as const,
      medicalGuidance: analyzeMedicalProfile("гастродуоденит, дгр, дсо, сдст", "", "", "flare"),
    };
    for (const ctx of [valeriiFlareCtx, annaFlareCtx]) {
      const plan = demoWorkoutPlan(ctx);
      expect(plan.title).toBe("Щадящая неделя движения");
      for (const s of plan.days.flatMap((d) => d.sessions)) {
        const ex = EXERCISES.find((e) => e.id === s.exercise_id);
        expect(ex?.level).not.toBe("athletic");
      }
    }
  });

  it("includes at least 30 dedicated gym strength exercises with valid images and strict filtering", () => {
    const gymStrength = EXERCISES.filter(
      (e) => e.venues.includes("gym") && e.kind === "strength" && (e.id.startsWith("gym_") || e.id === "incline_dumbbell_row"),
    );
    expect(gymStrength.length).toBeGreaterThanOrEqual(30);

    for (const ex of EXERCISES) {
      expect(ex.image).toBeTruthy();
      const diskPath = resolve(process.cwd(), "public", ex.image!.replace(/^\//, ""));
      expect(existsSync(diskPath), `missing image ${ex.image} for ${ex.id}`).toBe(true);
    }

    const valeriiCalmSafe = new Set(filterSafeExercises(analyzeMedicalProfile("рассеянный склероз в ремиссии; геморрой III стадии", "", "", "calm").flags, "gym").map((e) => e.id));
    const valeriiFlareSafe = new Set(filterSafeExercises(analyzeMedicalProfile("рассеянный склероз; геморрой III стадии", "", "", "flare").flags, "gym").map((e) => e.id));
    const annaSafe = new Set(filterSafeExercises(analyzeMedicalProfile("гастродуоденит, дгр, дсо, сдст", "", "", "calm").flags, "gym").map((e) => e.id));
    const shoulderSafe = new Set(filterSafeExercises(analyzeMedicalProfile("", "травма плеча", "", "calm").flags, "gym").map((e) => e.id));

    expect(valeriiCalmSafe.has("gym_barbell_squat")).toBe(true);
    expect(valeriiCalmSafe.has("gym_goblet_squat")).toBe(true);
    expect(valeriiCalmSafe.has("gym_barbell_bench_press")).toBe(true);

    for (const ex of gymStrength) {
      if (ex.contraFlags.includes("noValsalva") || ex.contraFlags.includes("noStraining")) {
        expect(valeriiFlareSafe.has(ex.id), `${ex.id} should be filtered for Valerii in flare`).toBe(false);
      }
      if (ex.contraFlags.includes("noHyperextension") || ex.contraFlags.includes("noHeavyAxial")) {
        expect(annaSafe.has(ex.id), `${ex.id} should be filtered for Anna`).toBe(false);
      }
      if (ex.contraFlags.includes("protectShoulder") || ex.contraFlags.includes("noOverhead")) {
        expect(shoulderSafe.has(ex.id), `${ex.id} should be filtered for shoulder protection`).toBe(false);
      }
    }
  });

  it("builds complementary karate/martial-arts conditioning and silently respects shoulder safety", () => {
    const healthyKarate: CoachContext = {
      ...makeCtx("", "calm"),
      venue: "mixed",
      stepsGoalMin: 7000,
      stepsGoalMax: 9000,
      profile: {
        ...baseProfile,
        equipment: "home_bodyweight",
        fitness_level: "intermediate",
        preferred_pace: "moderate",
        constraints_notes: "карате пн/ср/пт",
      },
    };
    const plan = demoWorkoutPlan(healthyKarate);
    expect(plan.title).toBe("ОФП и мобильность (единоборства)");
    expect(plan.days).toHaveLength(7);
    const ids = new Set(plan.days.flatMap((d) => d.sessions).map((s) => s.exercise_id));
    expect(ids.has("ma_hip_mobility_90_90")).toBe(true);
    expect(ids.has("ma_single_leg_rdl_reach")).toBe(true);
    expect(ids.has("ma_thoracic_rotation_open")).toBe(true);

    const shoulderKarate: CoachContext = {
      ...healthyKarate,
      medicalGuidance: undefined,
      profile: {
        ...healthyKarate.profile,
        injuries: "растянул плечо на карате",
      },
    };
    const safePlan = demoWorkoutPlan(shoulderKarate);
    expect(safePlan.title).toBe("ОФП и мобильность (единоборства)");
    const text = `${safePlan.title} ${safePlan.summary} ${safePlan.days.map((d) => d.focus).join(" ")} ${safePlan.days.flatMap((d) => d.sessions).map((s) => `${s.title} ${s.notes}`).join(" ")}`;
    expect(text).not.toMatch(/травм|защита плеча/iu);
    expect(text).not.toMatch(/жим\p{L}*\s+над\s+голов|брусь|отжиман\p{L}*\s+(?:от\s+пола|уголком)|подтягиван|жим\s+л[её]жа|тяга\s+верхн/iu);
    const safeIds = new Set(safePlan.days.flatMap((d) => d.sessions).map((s) => s.exercise_id));
    expect(safeIds.has("gym_face_pull")).toBe(false);
    expect(safeIds.has("gym_goblet_squat")).toBe(false);
  });

  it("prevents venue/equipment mismatch and adapts plans + coach_note to training_focus", () => {
    const homeWithStaleGym: CoachContext = {
      ...makeCtx("", "calm"),
      venue: "home",
      trainingFocus: "glutes_legs",
      profile: {
        ...baseProfile,
        equipment: "gym",
        fitness_level: "intermediate",
        preferred_pace: "moderate",
        training_focus: "glutes_legs",
      },
    };
    const homePlan = demoWorkoutPlan(homeWithStaleGym);
    expect(homePlan.summary).toMatch(/^Формат: дома/i);
    expect(homePlan.summary).toContain("ягодицы и ноги");
    expect(homePlan.days.every((d) => Boolean(d.coach_note))).toBe(true);
    const homeIds = homePlan.days.flatMap((d) => d.sessions).map((s) => s.exercise_id).filter(Boolean) as string[];
    expect(homeIds.length).toBeGreaterThan(0);
    for (const id of homeIds) {
      const ex = EXERCISES.find((e) => e.id === id);
      expect(ex?.venues.includes("home"), `${id} should be valid for home venue`).toBe(true);
    }

    const outdoorPlan = demoWorkoutPlan({
      ...homeWithStaleGym,
      venue: "outdoor",
    });
    expect(outdoorPlan.summary).toMatch(/^Формат: улица и шаги/i);

    const gymGlutes = demoWorkoutPlan({
      ...homeWithStaleGym,
      venue: "gym",
      trainingFocus: "glutes_legs",
    });
    expect(gymGlutes.summary).toMatch(/^Формат: тренажёрный зал/i);
    expect(gymGlutes.days[0].focus).toBe("Ягодицы и задняя цепь");
    expect(gymGlutes.days[0].sessions.some((s) => s.exercise_id === "gym_hip_thrust")).toBe(true);

    const parsed = parseWorkoutPlan(
      {
        title: "Тест",
        summary: "Итог",
        days: [
          {
            date: "2026-12-21",
            weekday: "пн",
            focus: "Ягодицы",
            coach_note: "Тактическая задача дня.",
            sessions: [{ key: "s1", exercise_id: "gym_hip_thrust", title: "Ягодичный мост", kind: "strength", duration_min: 12, notes: "3x12" }],
          },
        ],
      },
      "2026-12-21",
      { ...homeWithStaleGym, venue: "gym" },
    );
    expect(parsed.days[0].coach_note).toBe("Тактическая задача дня.");

    const prompt = buildWorkoutPlannerPrompt({
      weekStart: "2026-12-21",
      goalMode: "lose",
      healthState: "calm",
      venue: "gym",
      trainingFocus: "back_posture",
      stepsGoalMin: 7000,
      stepsGoalMax: 10000,
      avgKcal7d: 1850,
      avgProtein7d: 130,
      avgSteps: 8200,
      weightTrendKg: -0.5,
      checkin: null,
      profile: { ...baseProfile, training_focus: "back_posture" },
      weatherSummary: "12 °C, ясно",
      recoveryMetrics: "сон 7 ч 20 мин, пульс покоя 62 уд/мин",
    });
    expect(prompt).toContain("Фокус тела / цель тренировок: Спина и осанка");
    expect(prompt).toContain("Погода: 12 °C, ясно");
    expect(prompt).toContain("Данные трекера");
  });

  it("hydrates compact Qwen4 {id, min, why} schema and preserves genuine rest days", () => {
    const ctx: CoachContext = {
      ...makeCtx("", "calm"),
      venue: "gym",
      weekStart: "2026-12-22",
      profile: { ...baseProfile, equipment: "gym", fitness_level: "intermediate", preferred_pace: "steady" },
    };
    const compactPayload = {
      title: "Компактный сплит",
      summary: "4 силовых дня и 2 дня отдыха под питание и восстановление.",
      days: [
        {
          date: "2026-12-22",
          focus: "Ягодицы и задняя цепь",
          coach_note: "Работаем через пятки без перегруза поясницы.",
          is_rest: false,
          sessions: [
            { id: "gym_hip_thrust", min: 14, why: "Прицельный акцент на ягодичные" },
            { id: "walk_treadmill_25", min: 25, why: "Спокойная заминка после силовой" },
          ],
        },
        {
          date: "2026-12-23",
          focus: "День полного отдыха",
          coach_note: "Сон 8 часов и вода по норме.",
          is_rest: true,
          sessions: [],
        },
        {
          date: "2026-12-24",
          focus: "Восстановление и дыхание",
          coach_note: "Спокойная перезагрузка нервной системы.",
          is_rest: false,
          sessions: [{ id: "breath_box_calm", min: 5, why: "Снижаем стресс вечером" }],
        },
      ],
    };

    const parsed = parseWorkoutPlan(compactPayload, "2026-12-22", ctx);
    expect(parsed.week_start).toBe("2026-12-22");
    expect(parsed.days).toHaveLength(7);

    // Compact session hydration
    const first = parsed.days[0].sessions[0];
    expect(first.exercise_id).toBe("gym_hip_thrust");
    expect(first.title).toBe("Ягодичный мост со штангой или в тренажёре");
    expect(first.kind).toBe("strength");
    expect(first.duration_min).toBe(14);
    expect(first.notes).toContain("Прицельный акцент на ягодичные");
    expect(first.venue).toBe("gym");

    const walk = parsed.days[0].sessions[1];
    expect(walk.steps_hint).toBe(walkStepsRange(25).label);

    const breath = parsed.days[2].sessions[0];
    expect(breath.breathing_plan?.total_sec).toBe(180);

    // Genuine rest day preserved without walk_calm_30 injection
    expect(parsed.days[1].is_rest).toBe(true);
    expect(parsed.days[1].sessions).toEqual([]);
    expect(parsed.days[1].coach_note).toBe("Сон 8 часов и вода по норме.");
  });

  it("supports rolling 7-day start from today, isLateEvening shift, and distinct steady vs flare splits", () => {
    const baseGymCtx: CoachContext = {
      ...makeCtx("", "calm"),
      weekStart: "2026-12-22",
      venue: "gym",
      stepsGoalMin: 9000,
      stepsGoalMax: 12000,
      profile: {
        ...baseProfile,
        equipment: "gym",
        fitness_level: "intermediate",
        preferred_pace: "steady",
      },
    };

    // Steady (На максимум): 4 strength days (6 exercises), 1 active/cardio day, 2 full rest days, no ma_hip_mobility_90_90
    const steadyPlan = demoWorkoutPlan(baseGymCtx);
    expect(steadyPlan.days[0].date).toBe("2026-12-22");
    expect(steadyPlan.days[6].date).toBe("2026-12-28");
    const steadyStrengthDays = steadyPlan.days.filter((d) => d.sessions.some((s) => s.kind === "strength"));
    const steadyRestDays = steadyPlan.days.filter((d) => d.is_rest && d.sessions.length === 0);
    expect(steadyStrengthDays).toHaveLength(4);
    expect(steadyRestDays).toHaveLength(2);
    for (const d of steadyStrengthDays) {
      expect(d.sessions.filter((s) => s.kind === "strength")).toHaveLength(6);
    }
    const steadyIds = new Set(steadyPlan.days.flatMap((d) => d.sessions).map((s) => s.exercise_id));
    expect(steadyIds.has("ma_hip_mobility_90_90")).toBe(false);
    // Active cardio/walk days capped cleanly (no 95-min multi-block marathon)
    for (const d of steadyPlan.days) {
      const totalWalkMin = d.sessions.filter((s) => s.kind === "walk").reduce((acc, s) => acc + s.duration_min, 0);
      expect(totalWalkMin).toBeLessThanOrEqual(35);
    }

    // Late evening shift: day 0 is rest, day 1 gets first full strength workout
    const latePlan = demoWorkoutPlan({ ...baseGymCtx, isLateEvening: true });
    expect(latePlan.days[0].is_rest).toBe(true);
    expect(latePlan.days[0].sessions).toEqual([]);
    expect(latePlan.days[1].sessions.filter((s) => s.kind === "strength")).toHaveLength(6);
    expect(latePlan.days.filter((d) => d.sessions.some((s) => s.kind === "strength"))).toHaveLength(4);
    expect(latePlan.days.filter((d) => d.is_rest && d.sessions.length === 0)).toHaveLength(2);

    const latePrompt = buildWorkoutPlannerPrompt({
      weekStart: "2026-12-22",
      goalMode: "lose",
      healthState: "calm",
      venue: "gym",
      stepsGoalMin: 9000,
      stepsGoalMax: 12000,
      avgKcal7d: null,
      avgProtein7d: null,
      avgSteps: null,
      weightTrendKg: null,
      checkin: null,
      profile: baseGymCtx.profile,
      isLateEvening: true,
    });
    expect(latePrompt).toContain("isLateEvening");

    // Moderate (Рабочий): 3 strength days через день, 2 active days, 2 full rest days
    const moderatePlan = demoWorkoutPlan({
      ...baseGymCtx,
      profile: { ...baseGymCtx.profile, preferred_pace: "moderate" },
    });
    expect(moderatePlan.days.filter((d) => d.sessions.some((s) => s.kind === "strength"))).toHaveLength(3);
    expect(moderatePlan.days.filter((d) => d.is_rest && d.sessions.length === 0)).toHaveLength(2);

    // Flare (Обострение): 0 strength days, gentle recovery/walks, 3 genuine rest days
    const flarePlan = demoWorkoutPlan({
      ...baseGymCtx,
      healthState: "flare",
      medicalGuidance: analyzeMedicalProfile("геморрой", "", "", "flare"),
    });
    expect(flarePlan.days.filter((d) => d.sessions.some((s) => s.kind === "strength"))).toHaveLength(0);
    expect(flarePlan.days.filter((d) => d.is_rest && d.sessions.length === 0)).toHaveLength(3);
  });
});
