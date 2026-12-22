import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildCoachChatSystemPrompt,
  MAX_COACH_CHAT_IMAGE_CHARS,
  validateCoachAction,
  validateCoachChatImage,
  validateCoachMealToAction,
} from "../functions/api/coach/chat";
import { HttpError } from "../functions/lib/http";
import { parseSleepDurationToMinutes } from "../functions/api/sync/activity";
import type { Env } from "../functions/lib/env";
import { maxBodyBytesForPath } from "../functions/lib/security";
import { completeJson, completeText } from "../functions/lib/openrouter";
import { demoWorkoutPlan, enforcePlanConstraints, type CoachContext } from "../shared/coach";
import { EXERCISES, filterSafeExercises, findExerciseById, getExerciseImage, isExerciseSafe, pickSafeReplacement } from "../shared/exercises";
import { analyzeMedicalProfile } from "../shared/medical-rules";
import { calculateMifflinTargets } from "../shared/nutrition";
import type { HealthProfile, HealthState, PreferredPace, Sex, TrainingVenue } from "../shared/types";
import { ApiError, api } from "../src/api";

const baseProfile: HealthProfile = {
  fitness_level: "intermediate",
  injuries: "",
  constraints_notes: "",
  equipment: "gym",
  preferred_pace: "moderate",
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

function buildCtx(opts: {
  displayName: string;
  medicalConditions?: string;
  injuries?: string;
  constraintsNotes?: string;
  equipment?: HealthProfile["equipment"];
  preferredPace?: PreferredPace;
  fitnessLevel?: HealthProfile["fitness_level"];
  venue?: TrainingVenue;
  healthState?: HealthState;
  goalMode?: CoachContext["goalMode"];
  stepsGoalMin?: number;
  stepsGoalMax?: number;
}): CoachContext {
  const healthState = opts.healthState ?? "calm";
  const medicalConditions = opts.medicalConditions ?? "";
  const injuries = opts.injuries ?? "";
  const med = analyzeMedicalProfile(medicalConditions, injuries, "", healthState);
  return {
    displayName: opts.displayName,
    weekStart: "2026-12-21",
    kcalTarget: 2000,
    proteinTarget: 140,
    avgKcal: 1900,
    avgProtein: 130,
    weightTrendKg: 0,
    avgSteps: 8000,
    stepsGoalMin: opts.stepsGoalMin ?? 7500,
    stepsGoalMax: opts.stepsGoalMax ?? 10500,
    holidayMode: false,
    profile: {
      ...baseProfile,
      medical_conditions: medicalConditions,
      injuries,
      constraints_notes: opts.constraintsNotes ?? "",
      equipment: opts.equipment ?? "gym",
      preferred_pace: opts.preferredPace ?? "moderate",
      fitness_level: opts.fitnessLevel ?? "intermediate",
    },
    checkin: null,
    recentFoods: [],
    loggedDays: 5,
    medicalFlags: medicalConditions,
    medicalGuidance: med,
    healthState,
    goalMode: opts.goalMode ?? "maintain",
    venue: opts.venue ?? "gym",
  };
}

function makeLlmEnv(overrides: Partial<Env> = {}): Env {
  return {
    DB: {} as D1Database,
    OPENROUTER_API_KEY: "sk-or-test-key",
    OPENROUTER_MODEL: "qwen/qwen4-35b-a3b",
    FALLBACK_MODEL: "qwen/qwen3.8-flash",
    FALLBACK_MODEL_2: "google/gemini-2.5-flash-lite",
    ...overrides,
  };
}

const ORIGINAL_FETCH = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = ORIGINAL_FETCH;
  vi.restoreAllMocks();
});

describe("regression suite for all 6 real accounts", () => {
  it("Valerii: calm remission allows gym split & realistic steps while flare enforces hard safety limits", () => {
    const valeriiConditions =
      "Ремиттирующий рассеянный склероз (МКБ-10: G35), полная клиническая ремиссия, в июле на МРТ был активный очаг без ухудшения состояния. Геморрой 3 стадии с выпадением узлов (кровотечения реже, при обострениях).";
    const calmMed = analyzeMedicalProfile(valeriiConditions, "", "", "calm");
    expect(calmMed.flags.flareMode).toBe(false);
    expect(calmMed.flags.noOverheating).toBe(false);
    expect(calmMed.flags.noValsalva).toBe(false);
    expect(calmMed.flags.heatSensitive).toBe(true);
    expect(analyzeMedicalProfile("Рассеянный склероз, сейчас активный очаг на МРТ", "", "", "calm").flags.flareMode).toBe(true);
    expect(analyzeMedicalProfile("при обострении гастродуоденита болит живот", "", "", "calm").flags.flareMode).toBe(true);
    expect(analyzeMedicalProfile("Обострение: редкие боли", "", "", "calm").flags.flareMode).toBe(true);

    const age = 2026 - 1985;
    for (const pace of ["moderate", "steady"] as const) {
      const targets = calculateMifflinTargets({
        sex: "male",
        age,
        height_cm: 178,
        weight_kg: 105,
        activity_level: "sedentary",
        goal_mode: "lose",
        target_weight_kg: 95,
        target_months: 4.5,
        medical_flags: calmMed.flags,
        health_state: "calm",
        training_venue: "gym",
        equipment: "gym",
        preferred_pace: pace,
      });
      expect(targets.recommended_steps_min).toBeGreaterThanOrEqual(7500);
      expect(targets.recommended_steps_max).toBeGreaterThanOrEqual(10500);
      expect(targets.recommended_steps_max).toBeGreaterThan(6000);

      const plan = demoWorkoutPlan(
        buildCtx({
          displayName: "Валерий",
          medicalConditions: valeriiConditions,
          equipment: "gym",
          preferredPace: pace,
          venue: "gym",
          healthState: "calm",
          goalMode: "lose",
          stepsGoalMin: targets.recommended_steps_min,
          stepsGoalMax: targets.recommended_steps_max,
        }),
      );
      expect(plan.title).toBe("Силовая неделя и прогрессия");
      const expectedPerDay = pace === "steady" ? 6 : 5;
      for (const dayIdx of [0, 2, 4]) {
        const sessions = plan.days[dayIdx].sessions;
        expect(sessions.length).toBeGreaterThanOrEqual(expectedPerDay);
        expect(sessions.some((s) => s.kind === "strength")).toBe(true);
        if (pace === "steady") expect(sessions).toHaveLength(6);
        const ids = sessions.map((s) => s.exercise_id);
        expect(ids).not.toContain("walk_home_15");
        expect(ids).not.toContain("breath_box_calm");
      }
    }

    // Positive activity_bridge when aggressive deadline creates a deficit gap
    const aggressive = calculateMifflinTargets({
      sex: "male",
      age,
      height_cm: 178,
      weight_kg: 105,
      activity_level: "sedentary",
      goal_mode: "lose",
      target_weight_kg: 95,
      target_months: 1.5,
      medical_flags: calmMed.flags,
      health_state: "calm",
      training_venue: "gym",
      equipment: "gym",
      preferred_pace: "moderate",
    });
    expect(aggressive.activity_bridge).toBeTruthy();
    expect(aggressive.activity_bridge!.needed_extra_kcal).toBeGreaterThan(0);

    // Flare mode enforces strict safety protections and caps steps <= 6000
    const flareMed = analyzeMedicalProfile(valeriiConditions, "", "", "flare");
    expect(flareMed.flags.flareMode).toBe(true);
    expect(flareMed.flags.noValsalva).toBe(true);
    expect(flareMed.flags.noStraining).toBe(true);
    expect(flareMed.flags.noOverheating).toBe(true);

    const flareTargets = calculateMifflinTargets({
      sex: "male",
      age,
      height_cm: 178,
      weight_kg: 105,
      activity_level: "sedentary",
      goal_mode: "lose",
      target_weight_kg: 95,
      target_months: 4.5,
      medical_flags: flareMed.flags,
      health_state: "flare",
      training_venue: "gym",
      equipment: "gym",
      preferred_pace: "moderate",
    });
    expect(flareTargets.recommended_steps_max).toBeLessThanOrEqual(6000);
    expect(flareTargets.recommended_steps_min).toBeLessThanOrEqual(3500);

    const flarePlan = demoWorkoutPlan(
      buildCtx({
        displayName: "Валерий",
        medicalConditions: valeriiConditions,
        equipment: "gym",
        preferredPace: "moderate",
        venue: "gym",
        healthState: "flare",
        goalMode: "lose",
      }),
    );
    expect(flarePlan.title).toBe("Щадящая неделя движения");
    for (const s of flarePlan.days.flatMap((d) => d.sessions)) {
      const ex = findExerciseById(s.exercise_id);
      if (ex) expect(isExerciseSafe(ex, flareMed.flags)).toBe(true);
    }

    const squat = findExerciseById("gym_barbell_squat")!;
    expect(getExerciseImage(squat, "male")).toMatch(/^\/visuals\/fit-w\//);
  });

  it("Anzhela: gym moderate produces 5 exercises on Mon/Wed/Fri without walk_home_15/breath_box_calm and uses /visuals/fit-m/", () => {
    const plan = demoWorkoutPlan(
      buildCtx({
        displayName: "Анжела",
        equipment: "gym",
        preferredPace: "moderate",
        venue: "gym",
        healthState: "calm",
      }),
    );
    for (const dayIdx of [0, 2, 4]) {
      const sessions = plan.days[dayIdx].sessions;
      expect(sessions).toHaveLength(5);
      const ids = sessions.map((s) => s.exercise_id);
      expect(ids).not.toContain("walk_home_15");
      expect(ids).not.toContain("breath_box_calm");
    }

    const latPulldown = findExerciseById("gym_lat_pulldown")!;
    const squat = findExerciseById("gym_barbell_squat")!;
    expect(getExerciseImage(latPulldown, "female")).toMatch(/^\/visuals\/fit-m\//);
    expect(getExerciseImage(squat, "female")).toMatch(/^\/visuals\/fit-m\//);
  });

  it("Anya: active GI flare keywords trigger flareMode and gentle GI protections even in calm healthState", () => {
    const anyaText = "Хронический гастродуоденит на фоне ДГР, обострение. ДЖВП: ДСО, обострение.";
    const med = analyzeMedicalProfile(anyaText, "", "", "calm");
    expect(med.flags.flareMode).toBe(true);
    expect(med.flags.gentleGi).toBe(true);
    expect(med.flags.postMealPause).toBe(true);
    expect(med.flags.noHeadDown).toBe(true);
    expect(med.flags.noAbdominalCompression).toBe(true);
    expect(med.flags.fatNotZero).toBe(true);

    const targets = calculateMifflinTargets({
      sex: "female",
      age: 28,
      height_cm: 165,
      weight_kg: 56,
      activity_level: "light",
      goal_mode: "maintain",
      medical_flags: med.flags,
      health_state: "calm",
    });
    expect(targets.recommended_steps_max).toBeLessThanOrEqual(6000);
    expect(targets.fat_g).toBeLessThanOrEqual(60);
    expect(targets.health_adjustments.some((a) => /ЖКТ|желчный/i.test(a))).toBe(true);

    const plan = demoWorkoutPlan(
      buildCtx({
        displayName: "Аня",
        medicalConditions: anyaText,
        equipment: "gym",
        venue: "gym",
        healthState: "calm",
      }),
    );
    expect(plan.title).toBe("Щадящая неделя движения");
    for (const s of plan.days.flatMap((d) => d.sessions)) {
      const ex = findExerciseById(s.exercise_id);
      if (ex) expect(isExerciseSafe(ex, med.flags)).toBe(true);
    }
  });

  it("Sonya: knee injury enables protectJoints & noDeepKneeLoad, filters deep squats, and uses /visuals/fit-m/", () => {
    const med = analyzeMedicalProfile("", "Колено", "", "calm");
    expect(med.flags.protectJoints).toBe(true);
    expect(med.flags.noDeepKneeLoad).toBe(true);

    const safeIds = new Set(filterSafeExercises(med.flags, "gym").map((e) => e.id));
    expect(safeIds.has("gym_barbell_squat")).toBe(false);
    expect(safeIds.has("gym_bulgarian_split_squat")).toBe(false);

    const plan = demoWorkoutPlan(
      buildCtx({
        displayName: "Соня",
        injuries: "Колено",
        equipment: "gym",
        venue: "gym",
        preferredPace: "moderate",
        healthState: "calm",
      }),
    );
    const planIds = new Set(plan.days.flatMap((d) => d.sessions).map((s) => s.exercise_id));
    expect(planIds.has("gym_barbell_squat")).toBe(false);
    expect(planIds.has("gym_bulgarian_split_squat")).toBe(false);
    for (const id of planIds) {
      const ex = findExerciseById(id);
      if (ex) expect(isExerciseSafe(ex, med.flags)).toBe(true);
    }

    const squat = findExerciseById("gym_barbell_squat")!;
    expect(getExerciseImage(squat, "female")).toMatch(/^\/visuals\/fit-m\//);
  });

  it("Vlad: karate + shoulder protection builds MA plan with shoulder exclusions and uses /visuals/fit-w/", () => {
    const med = analyzeMedicalProfile("", "травма плеча на карате", "", "calm");
    expect(med.flags.protectShoulder).toBe(true);
    expect(med.flags.noOverhead).toBe(true);

    const safeGymIds = new Set(filterSafeExercises(med.flags, "gym").map((e) => e.id));
    expect(safeGymIds.has("gym_overhead_db_press")).toBe(false);
    expect(safeGymIds.has("gym_barbell_bench_press")).toBe(false);
    expect(safeGymIds.has("gym_lat_pulldown")).toBe(false);

    const plan = demoWorkoutPlan(
      buildCtx({
        displayName: "Влад",
        injuries: "травма плеча на карате",
        constraintsNotes: "карате пн/ср/пт",
        equipment: "home_bodyweight",
        venue: "mixed",
        preferredPace: "moderate",
        healthState: "calm",
      }),
    );
    expect(plan.title).toBe("ОФП и мобильность (единоборства)");
    const ids = new Set(plan.days.flatMap((d) => d.sessions).map((s) => s.exercise_id));
    expect(ids.has("gym_face_pull")).toBe(false);
    expect(ids.has("gym_goblet_squat")).toBe(false);
    for (const id of ids) {
      const ex = findExerciseById(id);
      if (ex) expect(isExerciseSafe(ex, med.flags)).toBe(true);
    }

    const maHip = findExerciseById("ma_hip_mobility_90_90")!;
    expect(getExerciseImage(maHip, "male")).toMatch(/^\/visuals\/fit-w\//);
  });

  it("Volodya: sparse profile with nulls uses clean defaults without crashes and /visuals/fit-w/", () => {
    const med = analyzeMedicalProfile(undefined, undefined, undefined, "calm");
    expect(med.profiles).toHaveLength(0);
    expect(med.flags.flareMode).toBe(false);

    const targets = calculateMifflinTargets({
      sex: "male" satisfies Sex,
      age: Number(null),
      height_cm: Number(null),
      weight_kg: Number(null),
      activity_level: "light",
      goal_mode: "maintain",
      target_weight_kg: null,
      target_months: null,
      medical_flags: null,
      health_state: null,
      steps_goal_min: null,
      training_venue: null,
      equipment: null,
      preferred_pace: null,
    });
    expect(Number.isFinite(targets.kcal_target)).toBe(true);
    expect(targets.kcal_target).toBeGreaterThan(1400);
    expect(targets.protein_g).toBeGreaterThan(60);
    expect(targets.recommended_steps_min).toBeGreaterThanOrEqual(6000);

    const plan = demoWorkoutPlan(
      buildCtx({
        displayName: "Володя",
        medicalConditions: "",
        injuries: "",
        equipment: "home_bodyweight",
        venue: "home",
        preferredPace: "gentle",
        fitnessLevel: "beginner",
      }),
    );
    expect(plan.days).toHaveLength(7);
    expect(plan.days.some((d) => d.is_rest && d.sessions.length === 0)).toBe(true);
    expect(plan.days.every((d) => d.is_rest || d.sessions.length > 0)).toBe(true);

    const bench = findExerciseById("gym_barbell_bench_press")!;
    expect(getExerciseImage(bench, "male")).toMatch(/^\/visuals\/fit-w\//);
  });
});

describe("sleep sync parser (parseSleepDurationToMinutes)", () => {
  it("parses stopwatch strings, localized hour/min strings, and raw seconds accurately", () => {
    expect(parseSleepDurationToMinutes("07:15:00")).toBe(435);
    expect(parseSleepDurationToMinutes("05:12:34.567")).toBe(313);
    expect(parseSleepDurationToMinutes("420:30")).toBe(421);
    expect(parseSleepDurationToMinutes("7h 15m")).toBe(435);
    expect(parseSleepDurationToMinutes("5ч 20м")).toBe(320);
    expect(parseSleepDurationToMinutes("6 ч 45 мин")).toBe(405);
    expect(parseSleepDurationToMinutes(18000)).toBe(300);
  });

  it("rejects invalid, negative, and over-18h values", () => {
    expect(parseSleepDurationToMinutes(null)).toBeNull();
    expect(parseSleepDurationToMinutes(undefined)).toBeNull();
    expect(parseSleepDurationToMinutes("")).toBeNull();
    expect(parseSleepDurationToMinutes("not-a-duration")).toBeNull();
    expect(parseSleepDurationToMinutes(NaN)).toBeNull();
    expect(parseSleepDurationToMinutes(-300)).toBeNull();
    expect(parseSleepDurationToMinutes("-120")).toBeNull();
    expect(parseSleepDurationToMinutes("-05:00:00")).toBeNull();
    expect(parseSleepDurationToMinutes(19 * 3600)).toBeNull();
    expect(parseSleepDurationToMinutes("19:00:00")).toBeNull();
    expect(parseSleepDurationToMinutes("19h 0m")).toBeNull();
    expect(parseSleepDurationToMinutes("1100:00")).toBeNull();
  });
});

describe("OpenRouter reasoning & HTTP 400 retry behavior", () => {
  it("sends reasoning={enabled:false} for effort='none' and retries HTTP 400 first keeping reasoning, then bare", async () => {
    const sentBodies: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || "{}")) as Record<string, unknown>;
      sentBodies.push(body);
      if (sentBodies.length <= 2) {
        return new Response("Bad Request", { status: 400 });
      }
      return new Response(
        JSON.stringify({ choices: [{ message: { content: JSON.stringify({ ok: true, items: [] }) } }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await completeJson(
      makeLlmEnv(),
      [{ role: "user", content: "test" }],
      { task: "vision" },
    );

    expect(result.demo).toBe(false);
    expect(result.json).toEqual({ ok: true, items: [] });
    expect(sentBodies).toHaveLength(3);
    expect(sentBodies[0].reasoning).toEqual({ enabled: false });
    expect(sentBodies[0].response_format).toEqual({ type: "json_object" });
    expect(sentBodies[1].model).toBe(sentBodies[0].model);
    expect("response_format" in sentBodies[1]).toBe(false);
    expect(sentBodies[1].reasoning).toEqual({ enabled: false });
    expect(sentBodies[2].model).toBe(sentBodies[0].model);
    expect("response_format" in sentBodies[2]).toBe(false);
    expect("reasoning" in sentBodies[2]).toBe(false);
  });

  it("sends reasoning.effort='low' for text with maxTokens > 800 and retries HTTP 400 without reasoning", async () => {
    const sentBodies: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || "{}")) as Record<string, unknown>;
      sentBodies.push(body);
      if (sentBodies.length === 1) {
        return new Response("Unsupported param", { status: 400 });
      }
      return new Response(
        JSON.stringify({ choices: [{ message: { content: "Готово, держи ровный темп." } }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await completeText(
      makeLlmEnv(),
      [{ role: "user", content: "совет" }],
      { task: "text", maxTokens: 950 },
    );

    expect(result.text).toBe("Готово, держи ровный темп.");
    expect(sentBodies).toHaveLength(2);
    expect(sentBodies[0].reasoning).toEqual({ effort: "low" });
    expect(sentBodies[1].model).toBe(sentBodies[0].model);
    expect("reasoning" in sentBodies[1]).toBe(false);
    expect("response_format" in sentBodies[1]).toBe(false);
  });
});

describe("API client non-JSON error handling", () => {
  it("returns clear status-coded Russian messages for 403, 413, 524, and 500 without opaque 'Ошибка запроса'", async () => {
    const cases: Array<{ status: number; expectedMatch: RegExp }> = [
      { status: 403, expectedMatch: /403/ },
      { status: 413, expectedMatch: /413/ },
      { status: 524, expectedMatch: /524/ },
      { status: 500, expectedMatch: /500/ },
    ];

    for (const c of cases) {
      globalThis.fetch = vi.fn(async () => {
        return new Response("<html>Gateway error</html>", {
          status: c.status,
          headers: { "content-type": "text/html" },
        });
      }) as unknown as typeof fetch;

      let caught: unknown = null;
      try {
        await api("/api/coach/plan", { method: "POST" });
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(ApiError);
      const apiErr = caught as ApiError;
      expect(apiErr.status).toBe(c.status);
      expect(apiErr.message).toMatch(c.expectedMatch);
      expect(apiErr.message).not.toBe("Ошибка запроса");
    }

    // Verify all exercises have unique IDs and valid non-empty image URLs
    const uniqueExerciseIds = new Set(EXERCISES.map((e) => e.id));
    expect(uniqueExerciseIds.size).toBe(EXERCISES.length);
    expect(EXERCISES.every((e) => Boolean(e.image))).toBe(true);

    // Verify gym filtering excludes breathing exercises & pickSafeReplacement reuses treadmill walk in gym
    const gymIds = new Set(filterSafeExercises(null, "gym").map((e) => e.id));
    expect(gymIds.has("breath_box_calm")).toBe(false);
    expect(gymIds.has("breath_exhale_long")).toBe(false);
    expect(pickSafeReplacement(new Set(["walk_treadmill_25"]), null, "gym", "walk").id).toBe("walk_treadmill_25");

    // Verify /api/analyze/photo allows 4 MiB body
    expect(maxBodyBytesForPath("/api/analyze/photo")).toBe(4 * 1024 * 1024);

    // Verify affirmativeText does not falsely replace safe exercises with negated phrases
    const kneeAndFlareCtx = buildCtx({
      displayName: "Тест",
      medicalConditions: "Геморрой обострение",
      injuries: "Колено",
      healthState: "flare",
      venue: "home",
    });
    const enforced = enforcePlanConstraints(
      {
        week_start: "2026-12-21",
        title: "Тест",
        summary: "Тест",
        days: [
          {
            date: "2026-12-21",
            weekday: "Пн",
            focus: "Ноги",
            sessions: [
              {
                key: "s0",
                kind: "mobility",
                title: "Мягкая разминка без глубоких приседаний",
                duration_min: 10,
                notes: "Дыши ровно, без задержки дыхания и натуживания.",
              },
            ],
          },
        ],
      },
      kneeAndFlareCtx,
    );
    expect(enforced.days[0].sessions[0].title).toBe("Мягкая разминка без глубоких приседаний");
  });
});

describe("Coach chat multi-turn & action validation", () => {
  it("supports assistant role in completeJson multi-turn messages", async () => {
    const sentBodies: Array<Record<string, unknown>> = [];
    globalThis.fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      sentBodies.push(JSON.parse(String(init?.body || "{}")) as Record<string, unknown>);
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ reply: "Сделаем мягче.", action: null }) } }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const result = await completeJson(
      makeLlmEnv(),
      [
        { role: "system", content: "system" },
        { role: "user", content: "Почему такой план?" },
        { role: "assistant", content: "Потому что умеренный темп." },
        { role: "user", content: "Хочу полегче" },
      ],
      { task: "text", reasoningEffort: "none", maxTokens: 1400 },
    );

    expect(result.json).toEqual({ reply: "Сделаем мягче.", action: null });
    expect(sentBodies[0].messages).toEqual([
      { role: "system", content: "system" },
      { role: "user", content: "Почему такой план?" },
      { role: "assistant", content: "Потому что умеренный темп." },
      { role: "user", content: "Хочу полегче" },
    ]);
  });

  it("validates allowed coach chat actions and rejects invalid payloads", () => {
    expect(
      validateCoachAction({
        type: "update_pace",
        label: "Перейти на Лайт",
        payload: { preferred_pace: "gentle" },
      }),
    ).toEqual({
      type: "update_pace",
      label: "Перейти на Лайт",
      payload: { preferred_pace: "gentle" },
    });

    expect(
      validateCoachAction({
        type: "update_venue",
        label: "Переключить на Дом",
        payload: { training_venue: "home" },
      }),
    ).toEqual({
      type: "update_venue",
      label: "Переключить на Дом",
      payload: { training_venue: "home" },
    });

    expect(
      validateCoachAction({
        type: "update_focus",
        label: "Фокус: спина",
        payload: { training_focus: "back_posture" },
      }),
    ).toEqual({
      type: "update_focus",
      label: "Фокус: спина",
      payload: { training_focus: "back_posture" },
    });

    expect(
      validateCoachAction({
        type: "update_steps",
        label: "Шаги 6000-8500",
        payload: { steps_goal_min: 6000, steps_goal_max: 8500 },
      }),
    ).toEqual({
      type: "update_steps",
      label: "Шаги 6000-8500",
      payload: { steps_goal_min: 6000, steps_goal_max: 8500 },
    });

    expect(validateCoachAction({ type: "rebuild_plan", label: "Пересобрать", payload: {} })).toEqual({
      type: "rebuild_plan",
      label: "Пересобрать",
      payload: {},
    });

    // Reject invalid values / bounds / unknown types
    expect(validateCoachAction({ type: "update_pace", label: "x", payload: { preferred_pace: "extreme" } })).toBeNull();
    expect(validateCoachAction({ type: "update_venue", label: "x", payload: { training_venue: "pool" } })).toBeNull();
    expect(validateCoachAction({ type: "update_focus", label: "x", payload: { training_focus: "yoga" } })).toBeNull();
    expect(validateCoachAction({ type: "update_steps", label: "x", payload: { steps_goal_min: 1000, steps_goal_max: 5000 } })).toBeNull();
    expect(validateCoachAction({ type: "update_steps", label: "x", payload: { steps_goal_min: 9000, steps_goal_max: 7000 } })).toBeNull();
    expect(validateCoachAction({ type: "delete_account", label: "x", payload: {} })).toBeNull();
  });

  it("enforces strict clinical & off-topic guardrails in coach system prompt", () => {
    const prompt = buildCoachChatSystemPrompt("Цель: lose, режим: calm");
    expect(prompt).toMatch(/Строгие границы темы/);
    expect(prompt).toMatch(/программирование|политика|шутки/);
    expect(prompt).toMatch(/Строгое соблюдение системных правил/);
    expect(prompt).toMatch(/calm.*flare|flare/i);
    expect(prompt).toMatch(/еда ↔ тренировки/);
  });

  it("validates multimodal coach chat images (400/413) and meal-to-log_meal actions", () => {
    const validPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    expect(validateCoachChatImage(undefined)).toBeNull();
    expect(validateCoachChatImage(validPng)).toBe(validPng);

    let badFormatErr: unknown = null;
    try {
      validateCoachChatImage("https://example.com/food.jpg");
    } catch (err) {
      badFormatErr = err;
    }
    expect(badFormatErr).toBeInstanceOf(HttpError);
    expect((badFormatErr as HttpError).status).toBe(400);

    let oversizedErr: unknown = null;
    try {
      validateCoachChatImage("data:image/jpeg;base64," + "A".repeat(MAX_COACH_CHAT_IMAGE_CHARS));
    } catch (err) {
      oversizedErr = err;
    }
    expect(oversizedErr).toBeInstanceOf(HttpError);
    expect((oversizedErr as HttpError).status).toBe(413);

    const mealAction = validateCoachMealToAction({
      title: "Творог с ягодами",
      meal_type: "snack",
      items: [
        { name: "Творог 5%", grams: 180, kcal: 218, protein_g: 30, fat_g: 9, carbs_g: 5 },
        { name: "Голубика", grams: 70, kcal: 40, protein_g: 0.5, fat_g: 0.2, carbs_g: 9.8 },
      ],
    });
    expect(mealAction).toEqual({
      type: "log_meal",
      label: "Записать: Творог с ягодами - 258 ккал (Б 31 · Ж 9 · У 15)",
      payload: {
        meal_type: "snack",
        items: [
          { name: "Творог 5%", grams: 180, kcal: 218, protein_g: 30, fat_g: 9, carbs_g: 5 },
          { name: "Голубика", grams: 70, kcal: 40, protein_g: 0.5, fat_g: 0.2, carbs_g: 9.8 },
        ],
      },
    });

    // Reject empty, >8 items, or non-finite values
    expect(validateCoachMealToAction({ title: "Пусто", meal_type: "lunch", items: [] })).toBeNull();
    expect(
      validateCoachMealToAction({
        title: "Много",
        meal_type: "lunch",
        items: Array.from({ length: 9 }, (_, i) => ({
          name: `Блюдо ${i}`,
          grams: 50,
          kcal: 50,
          protein_g: 5,
          fat_g: 1,
          carbs_g: 5,
        })),
      }),
    ).toBeNull();
    expect(
      validateCoachMealToAction({
        title: "Битое",
        meal_type: "lunch",
        items: [{ name: "Суп", grams: 0, kcal: NaN, protein_g: 5, fat_g: 2, carbs_g: 10 }],
      }),
    ).toBeNull();
  });
});
