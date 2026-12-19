import { demoCoachAdvice, mondayOf, needsRecovery, type CoachContext } from "../../../shared/coach";
import { ADVICE_SYSTEM_PROMPT, adviceUserPrompt } from "../../../shared/prompts";
import { isDemoAi } from "../../lib/env";
import { json, withUser } from "../../lib/handler";
import { readJson } from "../../lib/http";
import { completeText } from "../../lib/openrouter";
import {
  getCheckin,
  getHealthProfile,
  getSettings,
  getSummary,
  getWorkoutPlan,
  recentFoodNames,
  userToday,
} from "../../lib/store";
import { sanitizeText } from "../../lib/validate";

export const onRequestPost = withUser(async ({ request, env, user }) => {
  const body = await readJson<{ question?: string }>(request).catch(() => ({ question: "" }));
  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  const summary = await getSummary(env.DB, user.id, today);
  const settings = await getSettings(env.DB, user.id);
  const checkin = await getCheckin(env.DB, user.id, today);
  const profile = await getHealthProfile(env.DB, user.id);
  const plan = await getWorkoutPlan(env.DB, user.id, mondayOf(today));
  const todayPlan = plan?.days.find((d) => d.date === today);
  const workoutToday = todayPlan
    ? `${todayPlan.focus}: ${todayPlan.sessions.map((s) => s.title).join(", ")}`
    : "план ещё не собран";
  const ctx: CoachContext & { remainingKcal: number; remainingProtein: number } = {
    displayName: user.display_name,
    weekStart: mondayOf(today),
    kcalTarget: summary.targets.kcal,
    proteinTarget: summary.targets.protein_g,
    avgKcal: summary.eaten.kcal,
    avgProtein: summary.eaten.protein_g,
    weightTrendKg: null,
    avgSteps: summary.steps,
    stepsGoalMin: settings.steps_goal_min,
    holidayMode: settings.holiday_mode,
    profile,
    checkin,
    recentFoods: await recentFoodNames(env.DB, user.id),
    loggedDays: summary.meals.length ? 1 : 0,
    remainingKcal: summary.remaining.kcal,
    remainingProtein: summary.remaining.protein_g,
  };

  if (isDemoAi(env)) {
    return json({ text: demoCoachAdvice(ctx), demo: true, model: "demo-local" });
  }

  try {
    const completion = await completeText(env, [
      { role: "system", content: ADVICE_SYSTEM_PROMPT },
      {
        role: "user",
        content: adviceUserPrompt({
          timeNow: new Date().toISOString(),
          kcalTarget: summary.targets.kcal,
          proteinTarget: summary.targets.protein_g,
          eatenKcal: summary.eaten.kcal,
          eatenProtein: summary.eaten.protein_g,
          eatenFat: summary.eaten.fat_g,
          eatenCarbs: summary.eaten.carbs_g,
          steps: summary.steps,
          holidayMode: settings.holiday_mode,
          maintenanceKcal: settings.maintenance_kcal,
          usualFoods: ctx.recentFoods.join(", "),
          checkin: checkin
            ? `энергия ${checkin.energy}/5, настроение ${checkin.mood}/5, сон ${checkin.sleep_hours ?? "?"} ч${needsRecovery(ctx) ? ", нужен мягкий день" : ""}`
            : "чек-ина ещё не было",
          workoutToday,
          question: sanitizeText(body.question, 240),
        }),
      },
    ]);
    return json({ text: completion.text, demo: false, model: completion.model });
  } catch {
    return json({ text: demoCoachAdvice(ctx), demo: true, model: "demo-fallback" });
  }
});
