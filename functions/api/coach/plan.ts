import {
  demoWorkoutPlan,
  enforcePlanConstraints,
  parseWorkoutPlan,
  type CoachContext,
} from "../../../shared/coach";
import { buildWorkoutPlannerPrompt } from "../../../shared/context";
import { computeCycleStatus } from "../../../shared/cycle";
import { filterSafeExercises } from "../../../shared/exercises";
import { analyzeMedicalProfile } from "../../../shared/medical-rules";
import { addDaysIso, formatGoalTargetSummary } from "../../../shared/nutrition";
import { WORKOUT_PLANNER_SYSTEM_PROMPT } from "../../../shared/prompts";
import { summarizeWeather, weatherCacheKey, type WeatherSnapshot } from "../../../shared/weather";
import { isDemoAi } from "../../lib/env";
import { json, withUser } from "../../lib/handler";
import { HttpError } from "../../lib/http";
import { completeJson } from "../../lib/openrouter";
import { enforceAiRateLimit } from "../../lib/ratelimit";
import {
  getCheckin,
  getCycleLog,
  getHealthProfile,
  getSettings,
  getWorkoutPlan,
  historyRange,
  medicalFlagsSummary,
  recentFoodNames,
  saveWorkoutPlan,
  userToday,
} from "../../lib/store";

export const onRequestGet = withUser(async ({ env, user }) => {
  const settings = await getSettings(env.DB, user.id);
  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  const planStart = today;
  if (!settings.module_workouts) {
    return json({ plan: null, week_start: planStart, today, disabled: true, day_override: null });
  }
  const dayOverride = await env.DB.prepare("SELECT venue_override, reason FROM workout_day_overrides WHERE user_id = ? AND date = ?")
    .bind(user.id, today)
    .first<{ venue_override: string; reason: string }>()
    .catch(() => null);
  const plan = await getWorkoutPlan(env.DB, user.id, planStart, today);
  return json({
    plan,
    week_start: plan?.week_start ?? planStart,
    today,
    disabled: false,
    day_override: dayOverride,
  });
});

function currentHourInZone(timeZone: string): number {
  try {
    const hourStr = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "2-digit",
      hour12: false,
    }).format(new Date());
    const parsed = Number(hourStr);
    return Number.isFinite(parsed) ? parsed % 24 : 12;
  } catch {
    return 12;
  }
}

export const onRequestPost = withUser(async ({ env, user }) => {
  const settings = await getSettings(env.DB, user.id);
  // Strict server-side guard: block OpenRouter call when Workouts module is disabled
  if (!settings.module_workouts) {
    throw new HttpError("Модуль «Тренировки и план движения» выключен в профиле", 403);
  }

  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  const planStart = today;
  const currentHour = currentHourInZone(settings.timezone || "Asia/Yerevan");
  const isLateEvening = currentHour >= 20;
  const ctx = await buildContext(env.DB, user.id, user.display_name, today, planStart, isLateEvening);
  const safeExercises = filterSafeExercises(ctx.medicalGuidance?.flags, ctx.venue || settings.training_venue);

  let plan = demoWorkoutPlan(ctx);
  let model = "demo-local";
  let demo = true;
  let fallbackReason: string | undefined;

  if (!isDemoAi(env)) {
    await enforceAiRateLimit(env.DB, user.id, env);
    try {
      const goalDetail = formatGoalTargetSummary({
        goalMode: settings.goal_mode,
        currentWeightKg: user.weight_kg,
        targetWeightKg: settings.target_weight_kg,
        targetMonths: settings.target_months,
        goalNote: settings.goal_note,
      });
      const userPrompt = buildWorkoutPlannerPrompt({
        weekStart: planStart,
        goalMode: settings.goal_mode,
        goalDetail,
        healthState: settings.health_state,
        venue: ctx.venue || settings.training_venue,
        trainingFocus: ctx.trainingFocus || ctx.profile.training_focus || "full_body",
        stepsGoalMin: ctx.stepsGoalMin,
        stepsGoalMax: ctx.stepsGoalMax,
        kcalTarget: ctx.kcalTarget,
        proteinTarget: ctx.proteinTarget,
        fatTarget: ctx.fatTarget,
        carbsTarget: ctx.carbsTarget,
        avgKcal7d: ctx.loggedDays ? ctx.avgKcal : null,
        avgProtein7d: ctx.loggedDays ? ctx.avgProtein : null,
        avgCarbs7d: ctx.loggedDays ? ctx.avgCarbs : null,
        avgFat7d: ctx.loggedDays ? ctx.avgFat : null,
        avgWaterMl7d: ctx.avgWaterMl,
        waterGoalMl: ctx.waterGoalMl,
        avgSteps: ctx.avgSteps,
        weightTrendKg: ctx.weightTrendKg,
        checkin: ctx.checkin,
        profile: ctx.profile,
        medicalGuidance: ctx.medicalGuidance,
        weatherSummary: ctx.weatherSummary,
        recoveryMetrics: ctx.recoveryMetrics,
        cycleNote: ctx.cyclePhaseLabel,
        sex: user.sex,
        isLateEvening,
        safeExerciseIds: safeExercises.map((e) => e.id),
        safeExercises: safeExercises.map((e) => ({
          id: e.id,
          title: e.title,
          kind: e.kind,
          params: { sets: e.params.sets, reps: e.params.reps },
        })),
      });
      const completion = await completeJson(
        env,
        [
          { role: "system", content: WORKOUT_PLANNER_SYSTEM_PROMPT },
          { role: "user", content: userPrompt },
        ],
        {
          task: "text",
          temperature: 0.3,
          maxTokens: 2000,
          reasoningEffort: "none",
          timeoutMs: 28_000,
          totalBudgetMs: 55_000,
        },
      );
      plan = parseWorkoutPlan(completion.json, planStart, ctx);
      model = completion.model;
      demo = false;
    } catch (err) {
      fallbackReason = err instanceof Error ? err.message.slice(0, 120) : "unknown";
      plan = enforcePlanConstraints(demoWorkoutPlan(ctx), ctx);
      model = "demo-fallback";
      demo = true;
    }
  } else {
    plan = enforcePlanConstraints(plan, ctx);
  }

  const saved = await saveWorkoutPlan(env.DB, user.id, plan, model);
  return json({ plan: saved, demo, model, fallback_reason: fallbackReason });
});

async function buildContext(
  db: D1Database,
  userId: number,
  displayName: string,
  today: string,
  weekStart: string,
  isLateEvening = false,
): Promise<
  CoachContext & {
    fatTarget: number;
    carbsTarget: number;
    waterGoalMl: number;
    avgCarbs: number;
    avgFat: number;
    avgWaterMl: number | null;
  }
> {
  const settings = await getSettings(db, userId);
  const history = await historyRange(db, userId, addDaysIso(today, -7), today, today);
  const kcalTarget = settings.holiday_mode ? settings.maintenance_kcal : settings.kcal_target;

  // Use last 3-7 realistic completed days; exclude obviously incomplete/test days (<50% target) when >=2 normal days exist
  const loggedDaysAll = history.filter((d) => d.has_meals && (d.kcal ?? 0) > 0 && !d.is_today);
  const realistic = loggedDaysAll.filter((d) => (d.kcal ?? 0) >= kcalTarget * 0.5);
  const basis = realistic.length >= 2 ? realistic : loggedDaysAll;

  const avgKcal = basis.length ? basis.reduce((s, d) => s + (d.kcal ?? 0), 0) / basis.length : 0;
  const avgProtein = basis.length ? basis.reduce((s, d) => s + (d.protein_g ?? 0), 0) / basis.length : 0;
  const avgCarbs = basis.length ? basis.reduce((s, d) => s + (d.carbs_g ?? 0), 0) / basis.length : 0;
  const avgFat = basis.length ? basis.reduce((s, d) => s + (d.fat_g ?? 0), 0) / basis.length : 0;
  const waterRows = await db
    .prepare("SELECT date, SUM(ml) as ml FROM water_logs WHERE user_id = ? AND date >= ? AND date < ? GROUP BY date")
    .bind(userId, addDaysIso(today, -7), today)
    .all<{ date: string; ml: number }>()
    .then((r) => r.results || [])
    .catch(() => []);
  const waterLogged = waterRows.filter((r) => Number(r.ml) > 0);
  const avgWaterMl = waterLogged.length
    ? Math.round(waterLogged.reduce((s, r) => s + Number(r.ml), 0) / waterLogged.length)
    : null;
  const stepDays = history.filter((d) => d.steps != null && !d.is_today);
  const avgSteps = stepDays.length ? stepDays.reduce((s, d) => s + (d.steps || 0), 0) / stepDays.length : null;
  const weights = history.filter((d) => d.weight_kg != null);
  const weightTrendKg =
    weights.length >= 2
      ? Math.round((Number(weights[weights.length - 1].weight_kg) - Number(weights[0].weight_kg)) * 10) / 10
      : null;

  const cycle = settings.module_cycle ? await getCycleLog(db, userId, today) : null;
  const autoCycle = settings.module_cycle
    ? computeCycleStatus(settings.cycle_last_start, settings.cycle_length, today)
    : null;
  const cycleMap: Record<string, string> = {
    menstrual: "менструальная фаза (мягкая нагрузка)",
    follicular: "фолликулярная фаза",
    ovulation: "овуляция",
    luteal: "лютеиновая фаза (чуть мягче к концу)",
  };
  const cyclePhaseLabel = settings.cycle_hide_tips
    ? undefined
    : autoCycle
      ? `день ${autoCycle.day}/${autoCycle.cycleLength}, ${autoCycle.phaseLabel.toLowerCase()} фаза`
      : cycle
        ? cycleMap[cycle.phase]
        : undefined;

  const profile = await getHealthProfile(db, userId);
  const medicalFlags = settings.module_medical ? await medicalFlagsSummary(db, userId) : "";
  const injuriesText = profile.injuries || "";
  const condText = settings.module_medical ? profile.medical_conditions : "";
  const notesText = [settings.module_medical ? profile.medical_notes : "", injuriesText].filter(Boolean).join("\n");
  const medicalGuidance =
    settings.module_medical || injuriesText.trim()
      ? analyzeMedicalProfile(condText, notesText, medicalFlags, settings.health_state)
      : undefined;

  // Query latest weather_cache row (prefer user's saved coords if present)
  const coords = await db
    .prepare("SELECT weather_lat, weather_lon FROM settings WHERE user_id = ?")
    .bind(userId)
    .first<{ weather_lat: number | null; weather_lon: number | null }>()
    .catch(() => null);
  const weatherRow =
    coords?.weather_lat != null && coords?.weather_lon != null
      ? await db
          .prepare("SELECT json, fetched_at FROM weather_cache WHERE cache_key = ?")
          .bind(weatherCacheKey(coords.weather_lat, coords.weather_lon))
          .first<{ json: string; fetched_at: string }>()
          .catch(() => null)
      : await db
          .prepare("SELECT json, fetched_at FROM weather_cache ORDER BY fetched_at DESC LIMIT 1")
          .first<{ json: string; fetched_at: string }>()
          .catch(() => null);
  let weatherSummary: string | undefined;
  if (weatherRow?.json) {
    try {
      const snap = JSON.parse(weatherRow.json) as WeatherSnapshot;
      if (typeof snap.temp_c === "number") {
        const w = summarizeWeather(snap, medicalGuidance?.flags.heatSensitive);
        weatherSummary = `${snap.city ? `${snap.city}: ` : ""}${w.label}. ${w.tip}`;
      }
    } catch {
      weatherSummary = undefined;
    }
  }

  // Query latest daily_metrics row for userId
  const metricsRow = await db
    .prepare(
      "SELECT date, steps, resting_hr, stress_score, sleep_minutes, sleep_quality FROM daily_metrics WHERE user_id = ? ORDER BY date DESC LIMIT 1",
    )
    .bind(userId)
    .first<{
      date: string;
      steps: number | null;
      resting_hr: number | null;
      stress_score: number | null;
      sleep_minutes: number | null;
      sleep_quality: number | null;
    }>()
    .catch(() => null);
  const recoveryParts: string[] = [];
  if (metricsRow) {
    if (metricsRow.sleep_minutes != null && metricsRow.sleep_minutes > 0) {
      const h = Math.floor(metricsRow.sleep_minutes / 60);
      const m = metricsRow.sleep_minutes % 60;
      recoveryParts.push(`сон ${h} ч ${m} мин`);
    }
    if (metricsRow.sleep_quality != null) recoveryParts.push(`качество сна ${metricsRow.sleep_quality}/5`);
    if (metricsRow.steps != null) recoveryParts.push(`шаги (${metricsRow.date}) ${metricsRow.steps}`);
    if (metricsRow.resting_hr != null) recoveryParts.push(`пульс покоя ${metricsRow.resting_hr} уд/мин`);
    if (metricsRow.stress_score != null) recoveryParts.push(`стресс ${metricsRow.stress_score}/100`);
  }
  const recoveryMetrics = recoveryParts.length ? recoveryParts.join(", ") : undefined;

  return {
    displayName,
    weekStart,
    kcalTarget,
    proteinTarget: settings.protein_g,
    fatTarget: settings.fat_g,
    carbsTarget: settings.carbs_g,
    waterGoalMl: settings.water_goal_ml,
    avgKcal,
    avgProtein,
    avgCarbs,
    avgFat,
    avgWaterMl,
    weightTrendKg,
    avgSteps,
    stepsGoalMin: settings.steps_goal_min,
    stepsGoalMax: settings.steps_goal_max,
    holidayMode: settings.holiday_mode,
    profile,
    checkin: await getCheckin(db, userId, today),
    recentFoods: await recentFoodNames(db, userId),
    loggedDays: basis.length,
    cyclePhaseLabel,
    medicalFlags,
    medicalGuidance,
    healthState: settings.health_state,
    goalMode: settings.goal_mode,
    goalNote: settings.goal_note,
    venue: settings.training_venue,
    trainingFocus: profile.training_focus || "full_body",
    weatherSummary,
    recoveryMetrics,
    isLateEvening,
  };
}
