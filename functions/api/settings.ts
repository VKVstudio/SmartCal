import type { ActivityLevel, GoalMode, HealthState, ThemeMode, TrainingVenue } from "../../shared/types";
import { json, withUser } from "../lib/handler";
import { HttpError, readJson } from "../lib/http";
import { getSettings } from "../lib/store";
import { sanitizeText } from "../lib/validate";

const ACTIVITIES: ActivityLevel[] = ["sedentary", "light", "moderate", "active"];
const GOALS: GoalMode[] = ["lose", "maintain", "gain", "health"];
const THEMES: ThemeMode[] = ["light", "dark", "auto"];
const HEALTH_STATES: HealthState[] = ["calm", "flare"];
const VENUES: TrainingVenue[] = ["outdoor", "home", "gym", "mixed"];

export const onRequestGet = withUser(async ({ env, user }) => {
  return json({ settings: await getSettings(env.DB, user.id) });
});

export const onRequestPut = withUser(async ({ request, env, user }) => {
  const body = await readJson<Record<string, unknown>>(request);
  const current = await getSettings(env.DB, user.id);
  const next = {
    kcal_target: num(body.kcal_target, current.kcal_target, 1000, 5000),
    protein_g: num(body.protein_g, current.protein_g, 40, 300),
    fat_g: num(body.fat_g, current.fat_g, 20, 200),
    carbs_g: num(body.carbs_g, current.carbs_g, 40, 500),
    steps_goal_min: num(body.steps_goal_min, current.steps_goal_min, 1000, 40000),
    steps_goal_max: num(body.steps_goal_max, current.steps_goal_max, 1000, 50000),
    maintenance_kcal: num(body.maintenance_kcal, current.maintenance_kcal, 1200, 5000),
    holiday_mode: body.holiday_mode == null ? current.holiday_mode : Boolean(body.holiday_mode),
    advice_voice: body.advice_voice == null ? current.advice_voice : Boolean(body.advice_voice),
    timezone: sanitizeText(body.timezone, 64) || current.timezone,
    module_workouts: body.module_workouts == null ? current.module_workouts : Boolean(body.module_workouts),
    module_coach: body.module_coach == null ? current.module_coach : Boolean(body.module_coach),
    coach_manual_only: body.coach_manual_only == null ? current.coach_manual_only : Boolean(body.coach_manual_only),
    module_missions: body.module_missions == null ? current.module_missions : Boolean(body.module_missions),
    module_medical: body.module_medical == null ? current.module_medical : Boolean(body.module_medical),
    module_water: body.module_water == null ? current.module_water : Boolean(body.module_water),
    module_cycle: body.module_cycle == null ? current.module_cycle : Boolean(body.module_cycle),
    water_goal_ml: num(body.water_goal_ml, current.water_goal_ml, 800, 5000),
    activity_level: ACTIVITIES.includes(body.activity_level as ActivityLevel)
      ? (body.activity_level as ActivityLevel)
      : current.activity_level,
    goal_mode: GOALS.includes(body.goal_mode as GoalMode) ? (body.goal_mode as GoalMode) : current.goal_mode,
    theme: THEMES.includes(body.theme as ThemeMode) ? (body.theme as ThemeMode) : current.theme,
    health_state: HEALTH_STATES.includes(body.health_state as HealthState)
      ? (body.health_state as HealthState)
      : current.health_state,
    health_state_since:
      body.health_state != null && HEALTH_STATES.includes(body.health_state as HealthState) && body.health_state !== current.health_state
        ? new Date().toISOString()
        : current.health_state_since,
    training_venue: VENUES.includes(body.training_venue as TrainingVenue)
      ? (body.training_venue as TrainingVenue)
      : current.training_venue,
    wake_time:
      body.wake_time === null || body.wake_time === ""
        ? null
        : typeof body.wake_time === "string" && /^\d{2}:\d{2}$/.test(body.wake_time.trim())
          ? body.wake_time.trim()
          : current.wake_time,
    week_rules_seen: body.week_rules_seen == null ? current.week_rules_seen : Boolean(body.week_rules_seen),
    cycle_hide_tips: body.cycle_hide_tips == null ? current.cycle_hide_tips : Boolean(body.cycle_hide_tips),
    cycle_last_start:
      body.cycle_last_start === null || body.cycle_last_start === ""
        ? null
        : typeof body.cycle_last_start === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.cycle_last_start)
          ? body.cycle_last_start
          : current.cycle_last_start ?? null,
    cycle_length: num(body.cycle_length, current.cycle_length ?? 28, 21, 40),
    day_cutoff_hour: Math.round(num(body.day_cutoff_hour, current.day_cutoff_hour ?? 0, 0, 8)),
    day_cutoff_min: Math.round(num(body.day_cutoff_min, current.day_cutoff_min ?? 0, 0, 59)),
    target_weight_kg: optNum(body.target_weight_kg, current.target_weight_kg ?? null, 30, 250, 1),
    target_months: optNum(body.target_months, current.target_months ?? null, 0.5, 36, 1),
    goal_note:
      body.goal_note === undefined
        ? current.goal_note ?? null
        : body.goal_note === null || String(body.goal_note).trim() === ""
          ? null
          : sanitizeText(body.goal_note, 200),
  };
  if (next.steps_goal_max < next.steps_goal_min) {
    throw new HttpError("Верхняя цель шагов меньше нижней", 400);
  }
  await env.DB.prepare(
    `UPDATE settings SET
      kcal_target=?, protein_g=?, fat_g=?, carbs_g=?,
      steps_goal_min=?, steps_goal_max=?, maintenance_kcal=?,
      holiday_mode=?, advice_voice=?, timezone=?,
      module_workouts=?, module_coach=?, coach_manual_only=?,
      module_missions=?, module_medical=?, module_water=?, module_cycle=?,
      water_goal_ml=?, activity_level=?, goal_mode=?, theme=?,
      health_state=?, health_state_since=?, training_venue=?, wake_time=?,
      week_rules_seen=?, cycle_hide_tips=?, cycle_last_start=?, cycle_length=?,
      day_cutoff_hour=?, day_cutoff_min=?,
      target_weight_kg=?, target_months=?, goal_note=?
     WHERE user_id=?`,
  )
    .bind(
      next.kcal_target,
      next.protein_g,
      next.fat_g,
      next.carbs_g,
      next.steps_goal_min,
      next.steps_goal_max,
      next.maintenance_kcal,
      next.holiday_mode ? 1 : 0,
      next.advice_voice ? 1 : 0,
      next.timezone,
      next.module_workouts ? 1 : 0,
      next.module_coach ? 1 : 0,
      next.coach_manual_only ? 1 : 0,
      next.module_missions ? 1 : 0,
      next.module_medical ? 1 : 0,
      next.module_water ? 1 : 0,
      next.module_cycle ? 1 : 0,
      next.water_goal_ml,
      next.activity_level,
      next.goal_mode,
      next.theme,
      next.health_state,
      next.health_state_since,
      next.training_venue,
      next.wake_time,
      next.week_rules_seen ? 1 : 0,
      next.cycle_hide_tips ? 1 : 0,
      next.cycle_last_start,
      next.cycle_length,
      next.day_cutoff_hour,
      next.day_cutoff_min,
      next.target_weight_kg,
      next.target_months,
      next.goal_note,
      user.id,
    )
    .run();
  if (
    next.health_state !== current.health_state ||
    next.goal_mode !== current.goal_mode ||
    next.target_weight_kg !== (current.target_weight_kg ?? null) ||
    next.target_months !== (current.target_months ?? null) ||
    next.kcal_target !== current.kcal_target ||
    next.maintenance_kcal !== current.maintenance_kcal ||
    next.protein_g !== current.protein_g ||
    next.fat_g !== current.fat_g ||
    next.carbs_g !== current.carbs_g ||
    next.steps_goal_min !== current.steps_goal_min ||
    next.steps_goal_max !== current.steps_goal_max ||
    next.water_goal_ml !== current.water_goal_ml ||
    next.holiday_mode !== current.holiday_mode ||
    next.activity_level !== current.activity_level
  ) {
    await env.DB.prepare("DELETE FROM coach_cache WHERE user_id = ?").bind(user.id).run().catch(() => {});
  }
  return json({ settings: await getSettings(env.DB, user.id) });
});

function num(value: unknown, fallback: number, min: number, max: number): number {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function optNum(value: unknown, fallback: number | null, min: number, max: number, decimals: number): number | null {
  if (value === undefined) return fallback;
  if (value === null || String(value).trim() === "") return null;
  const n = Number(String(value).replace(",", "."));
  if (!Number.isFinite(n)) return fallback;
  const clamped = Math.min(max, Math.max(min, n));
  const f = 10 ** decimals;
  return Math.round(clamped * f) / f;
}
