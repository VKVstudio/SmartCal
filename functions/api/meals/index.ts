import { json, withUser } from "../../lib/handler";
import { HttpError, readJson } from "../../lib/http";
import { getSettings, getSummary, insertMeal, listMeals, prepareMealItem, refreshHabits, userToday } from "../../lib/store";
import { requireDate, requireMealType, requireSource, sanitizeText } from "../../lib/validate";
import type { RecognitionItem } from "../../../shared/types";
import { classifyMealTypeByRhythm, sumItems } from "../../../shared/nutrition";
import { normalizeItem } from "../../../shared/recognition";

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
  const items = (body.items || [])
    .map((item) => {
      const normalized = normalizeItem(
        {
          ...item,
          name: sanitizeText(item.name, 120) || "Блюдо",
          notes: sanitizeText(item.notes, 240),
        },
        item.source === "label" ? "label" : "estimated",
      );
      if (!normalized) return null;
      return prepareMealItem({
        ...normalized,
        ai_name: item.ai_name,
        ai_grams: item.ai_grams,
        ai_kcal: item.ai_kcal,
      });
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
  if (!items.length) throw new HttpError("Добавьте хотя бы одно блюдо", 400);
  const existing = await listMeals(env.DB, user.id, date);
  const settings = await getSettings(env.DB, user.id);
  const mealKcal = sumItems(items).kcal;
  const mealType = body.meal_type
    ? requireMealType(body.meal_type)
    : classifyMealTypeByRhythm({
        eatenAtMs: Date.now(),
        kcal: mealKcal,
        existingMeals: existing.map((m) => ({
          eatenAtMs: new Date(m.eaten_at).getTime(),
          meal_type: m.meal_type,
          kcal: sumItems(m.items).kcal,
        })),
        wakeTime: settings.wake_time,
      });
  const meal = await insertMeal(env.DB, user.id, {
    date,
    meal_type: mealType,
    source: requireSource(body.source),
    raw_input: sanitizeText(body.raw_input, 500),
    model: sanitizeText(body.model, 80) || null,
    items,
  });
  await refreshHabits(env.DB, user.id, date);
  return json({ meal, summary: await getSummary(env.DB, user.id, date) });
});
