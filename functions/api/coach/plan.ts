import {
  demoWorkoutPlan,
  enforcePlanConstraints,
  mondayOf,
  parseWorkoutPlan,
  type CoachContext,
} from "../../../shared/coach";
import { buildWorkoutPlannerPrompt } from "../../../shared/context";
import { computeCycleStatus } from "../../../shared/cycle";
import { filterSafeExercises } from "../../../shared/exercises";
import { analyzeMedicalProfile } from "../../../shared/medical-rules";
import { addDaysIso, formatGoalTargetSummary } from "../../../shared/nutrition";
import { WORKOUT_PLANNER_SYSTEM_PROMPT } from "../../../shared/prompts";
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
  const weekStart = mondayOf(today);
  if (!settings.module_workouts) {
    return json({ plan: null, week_start: weekStart, today, disabled: true, day_override: null });
  }
  const dayOverride = await env.DB.prepare("SELECT venue_override, reason FROM workout_day_overrides WHERE user_id = ? AND date = ?")
    .bind(user.id, today)
    .first<{ venue_override: string; reason: string }>()
    .catch(() => null);
  return json({
    plan: await getWorkoutPlan(env.DB, user.id, weekStart, today),
    week_start: weekStart,
    today,
    disabled: false,
    day_override: dayOverride,
  });
});

export const onRequestPost = withUser(async ({ env, user }) => {
  const settings = await getSettings(env.DB, user.id);
  // Strict server-side guard: block OpenRouter call when Workouts module is disabled
  if (!settings.module_workouts) {
    throw new HttpError("Модуль «Тренировки и план движения» выключен в профиле", 403);
  }

  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  const weekStart = mondayOf(today);
  const ctx = await buildContext(env.DB, user.id, user.display_name, today, weekStart);
  const safeExercises = filterSafeExercises(ctx.medicalGuidance?.flags, ctx.venue || settings.training_venue);

  let plan = demoWorkoutPlan(ctx);
  let model = "demo-local";
  let demo = true;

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
        weekStart,
        goalMode: settings.goal_mode,
        goalDetail,
        healthState: settings.health_state,
        venue: ctx.venue || settings.training_venue,
        stepsGoalMin: ctx.stepsGoalMin,
        stepsGoalMax: ctx.stepsGoalMax,
        avgKcal7d: ctx.loggedDays ? ctx.avgKcal : null,
        avgProtein7d: ctx.loggedDays ? ctx.avgProtein : null,
        avgSteps: ctx.avgSteps,
        weightTrendKg: ctx.weightTrendKg,
        checkin: ctx.checkin,
        profile: ctx.profile,
        medicalGuidance: ctx.medicalGuidance,
        cycleNote: ctx.cyclePhaseLabel,
        sex: user.sex,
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
        { task: "text", temperature: 0.25, maxTokens: 3400, reasoningEffort: "low" },
      );
      plan = parseWorkoutPlan(completion.json, weekStart, ctx);
      model = completion.model;
      demo = false;
    } catch {
      plan = enforcePlanConstraints(demoWorkoutPlan(ctx), ctx);
      model = "demo-fallback";
      demo = true;
    }
  } else {
    plan = enforcePlanConstraints(plan, ctx);
  }

  const saved = await saveWorkoutPlan(env.DB, user.id, plan, model);
  return json({ plan: saved, demo, model });
});

async function buildContext(
  db: D1Database,
  userId: number,
  displayName: string,
  today: string,
  weekStart: string,
): Promise<CoachContext> {
  const settings = await getSettings(db, userId);
  const history = await historyRange(db, userId, addDaysIso(today, -7), today, today);
  const kcalTarget = settings.holiday_mode ? settings.maintenance_kcal : settings.kcal_target;

  // Use last 3-7 realistic completed days; exclude obviously incomplete/test days (<50% target) when >=2 normal days exist
  const loggedDaysAll = history.filter((d) => d.has_meals && (d.kcal ?? 0) > 0 && !d.is_today);
  const realistic = loggedDaysAll.filter((d) => (d.kcal ?? 0) >= kcalTarget * 0.5);
  const basis = realistic.length >= 2 ? realistic : loggedDaysAll;

  const avgKcal = basis.length ? basis.reduce((s, d) => s + (d.kcal ?? 0), 0) / basis.length : 0;
  const avgProtein = basis.length ? basis.reduce((s, d) => s + (d.protein_g ?? 0), 0) / basis.length : 0;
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

  return {
    displayName,
    weekStart,
    kcalTarget,
    proteinTarget: settings.protein_g,
    avgKcal,
    avgProtein,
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
  };
}
