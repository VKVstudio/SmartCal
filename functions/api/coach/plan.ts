import { demoWorkoutPlan, mondayOf, parseWorkoutPlan, PLAN_SYSTEM_PROMPT, planUserPrompt, type CoachContext } from "../../../shared/coach";
import { addDaysIso } from "../../../shared/nutrition";
import { isDemoAi } from "../../lib/env";
import { json, withUser } from "../../lib/handler";
import { completeJson } from "../../lib/openrouter";
import {
  getCheckin,
  getHealthProfile,
  getSettings,
  getWorkoutPlan,
  historyRange,
  recentFoodNames,
  saveWorkoutPlan,
  userToday,
} from "../../lib/store";

export const onRequestGet = withUser(async ({ env, user }) => {
  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  const weekStart = mondayOf(today);
  return json({ plan: await getWorkoutPlan(env.DB, user.id, weekStart), week_start: weekStart, today });
});

export const onRequestPost = withUser(async ({ env, user }) => {
  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  const weekStart = mondayOf(today);
  const ctx = await buildContext(env.DB, user.id, user.display_name, today, weekStart);
  let plan = demoWorkoutPlan(ctx);
  let model = "demo-local";
  let demo = true;
  if (!isDemoAi(env)) {
    try {
      const completion = await completeJson(env, [
        { role: "system", content: PLAN_SYSTEM_PROMPT },
        { role: "user", content: planUserPrompt(ctx) },
      ]);
      plan = parseWorkoutPlan(completion.json, weekStart);
      model = completion.model;
      demo = false;
    } catch {
      plan = demoWorkoutPlan(ctx);
      model = "demo-fallback";
      demo = true;
    }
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
  const history = await historyRange(db, userId, addDaysIso(today, -6), today);
  const eatenDays = history.filter((d) => d.kcal > 0);
  const avgKcal = eatenDays.length ? eatenDays.reduce((s, d) => s + d.kcal, 0) / eatenDays.length : 0;
  const avgProtein = eatenDays.length ? eatenDays.reduce((s, d) => s + d.protein_g, 0) / eatenDays.length : 0;
  const stepDays = history.filter((d) => d.steps != null);
  const avgSteps = stepDays.length ? stepDays.reduce((s, d) => s + (d.steps || 0), 0) / stepDays.length : null;
  const weights = history.filter((d) => d.weight_kg != null);
  const weightTrendKg =
    weights.length >= 2 ? Number(weights[weights.length - 1].weight_kg) - Number(weights[0].weight_kg) : null;
  return {
    displayName,
    weekStart,
    kcalTarget: settings.holiday_mode ? settings.maintenance_kcal : settings.kcal_target,
    proteinTarget: settings.protein_g,
    avgKcal,
    avgProtein,
    weightTrendKg,
    avgSteps,
    stepsGoalMin: settings.steps_goal_min,
    holidayMode: settings.holiday_mode,
    profile: await getHealthProfile(db, userId),
    checkin: await getCheckin(db, userId, today),
    recentFoods: await recentFoodNames(db, userId),
    loggedDays: eatenDays.length,
  };
}
