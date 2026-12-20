import { json, withUser } from "../../lib/handler";
import { HttpError, readJson } from "../../lib/http";
import { deleteMeal, getSummary, refreshHabits, userToday } from "../../lib/store";
import { asPositiveId, requireDate, requireMealType } from "../../lib/validate";

export const onRequestPatch = withUser(async ({ request, env, user, params }) => {
  const id = asPositiveId(params.id);
  const body = await readJson<{ meal_type?: string; eaten_at?: string; date?: string }>(request);
  const row = await env.DB.prepare("SELECT id, date, eaten_at, meal_type, meal_type_manual FROM meals WHERE id = ? AND user_id = ?")
    .bind(id, user.id)
    .first<{ id: number; date: string; eaten_at: string; meal_type: string; meal_type_manual: number }>();
  if (!row) throw new HttpError("Запись не найдена", 404);

  let nextType = row.meal_type;
  let nextManual = Number(row.meal_type_manual || 0);
  if (body.meal_type != null) {
    nextType = requireMealType(body.meal_type);
    nextManual = 1;
  }

  let nextEatenAt = row.eaten_at;
  if (typeof body.eaten_at === "string" && body.eaten_at.trim()) {
    const parsed = new Date(body.eaten_at);
    if (Number.isNaN(parsed.getTime())) {
      throw new HttpError("Некорректное время приёма пищи", 400);
    }
    nextEatenAt = parsed.toISOString();
  }

  await env.DB.prepare("UPDATE meals SET meal_type = ?, meal_type_manual = ?, eaten_at = ? WHERE id = ? AND user_id = ?")
    .bind(nextType, nextManual, nextEatenAt, id, user.id)
    .run();

  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  const date = requireDate(body.date, row.date || today);
  return json({ ok: true, summary: await getSummary(env.DB, user.id, date) });
});

export const onRequestDelete = withUser(async ({ env, user, params, request }) => {
  const id = asPositiveId(params.id);
  const mealRow = await env.DB.prepare("SELECT date FROM meals WHERE id = ? AND user_id = ?")
    .bind(id, user.id)
    .first<{ date: string }>();
  await deleteMeal(env.DB, user.id, id);
  const url = new URL(request.url);
  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  const date = requireDate(url.searchParams.get("date"), mealRow?.date || today);
  await refreshHabits(env.DB, user.id, mealRow?.date || date);
  return json({ ok: true, summary: await getSummary(env.DB, user.id, date) });
});
