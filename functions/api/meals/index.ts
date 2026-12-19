import { json, withUser } from "../../lib/handler";
import { HttpError, readJson } from "../../lib/http";
import { getSummary, insertMeal, listMeals, refreshHabits, userToday } from "../../lib/store";
import { requireDate, requireMealType, requireSource, sanitizeText } from "../../lib/validate";
import type { RecognitionItem } from "../../../shared/types";

export const onRequestGet = withUser(async ({ request, env, user }) => {
  const url = new URL(request.url);
  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  const date = requireDate(url.searchParams.get("date"), today);
  return json({ date, meals: await listMeals(env.DB, user.id, date) });
});

export const onRequestPost = withUser(async ({ request, env, user }) => {
  const body = await readJson<{
    date?: string;
    meal_type?: string;
    source?: string;
    raw_input?: string;
    model?: string;
    items?: Array<RecognitionItem & { ai_name?: string; ai_grams?: number; ai_kcal?: number }>;
  }>(request);
  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  const date = requireDate(body.date, today);
  const items = (body.items || []).map((item) => ({
    name: sanitizeText(item.name, 120) || "Блюдо",
    grams: Math.max(0, Number(item.grams) || 0),
    kcal: Math.max(0, Number(item.kcal) || 0),
    protein_g: Math.max(0, Number(item.protein_g) || 0),
    fat_g: Math.max(0, Number(item.fat_g) || 0),
    carbs_g: Math.max(0, Number(item.carbs_g) || 0),
    confidence: Number(item.confidence) || 0,
    notes: sanitizeText(item.notes, 240),
    ai_name: item.ai_name,
    ai_grams: item.ai_grams,
    ai_kcal: item.ai_kcal,
  }));
  if (!items.length) throw new HttpError("Добавьте хотя бы одно блюдо", 400);
  const meal = await insertMeal(env.DB, user.id, {
    date,
    meal_type: requireMealType(body.meal_type || "snack"),
    source: requireSource(body.source),
    raw_input: sanitizeText(body.raw_input, 500),
    model: sanitizeText(body.model, 80) || null,
    items,
  });
  await refreshHabits(env.DB, user.id, date);
  return json({ meal, summary: await getSummary(env.DB, user.id, date) });
});
