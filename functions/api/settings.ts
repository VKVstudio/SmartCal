import { json, withUser } from "../lib/handler";
import { HttpError, readJson } from "../lib/http";
import { getSettings } from "../lib/store";
import { sanitizeText } from "../lib/validate";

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
  };
  if (next.steps_goal_max < next.steps_goal_min) throw new HttpError("Верхняя цель шагов меньше нижней", 400);
  await env.DB.prepare(
    `UPDATE settings SET kcal_target=?, protein_g=?, fat_g=?, carbs_g=?, steps_goal_min=?, steps_goal_max=?,
     maintenance_kcal=?, holiday_mode=?, advice_voice=?, timezone=? WHERE user_id=?`,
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
      user.id,
    )
    .run();
  return json({ settings: await getSettings(env.DB, user.id) });
});

function num(value: unknown, fallback: number, min: number, max: number): number {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}
