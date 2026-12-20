import { applyPortionMath } from "../../../shared/nutrition";
import { json, withUser } from "../../lib/handler";
import { HttpError, readJson } from "../../lib/http";
import { deleteMealItem, refreshHabits, updateMealItem } from "../../lib/store";
import { asPositiveId, sanitizeText } from "../../lib/validate";
import type { NutritionSource, Per100g } from "../../../shared/types";

export const onRequestPatch = withUser(async ({ request, env, user, params }) => {
  const id = asPositiveId(params.id);
  const body = await readJson<{
    name?: string;
    grams?: number;
    kcal?: number;
    protein_g?: number;
    fat_g?: number;
    carbs_g?: number;
    fiber_g?: number;
  }>(request);
  const current = await env.DB.prepare("SELECT * FROM meal_items WHERE id = ? AND user_id = ?")
    .bind(id, user.id)
    .first<Record<string, number | string>>();
  if (!current) throw new HttpError("Блюдо не найдено", 404);

  if (body.grams != null && !(Number(body.grams) > 0)) {
    throw new HttpError("Вес должен быть больше нуля", 400);
  }

  const per_100g: Per100g = {
    kcal: Number(current.per100_kcal ?? 0),
    protein_g: Number(current.per100_protein_g ?? 0),
    fat_g: Number(current.per100_fat_g ?? 0),
    carbs_g: Number(current.per100_carbs_g ?? 0),
    fiber_g: Number(current.per100_fiber_g ?? 0),
  };
  const source: NutritionSource = current.nutrition_source === "label" ? "label" : "estimated";

  let patch = {
    name: body.name != null ? sanitizeText(body.name, 120) : undefined,
    grams: body.grams != null ? Number(body.grams) : undefined,
    kcal: body.kcal != null ? Number(body.kcal) : undefined,
    protein_g: body.protein_g != null ? Number(body.protein_g) : undefined,
    fat_g: body.fat_g != null ? Number(body.fat_g) : undefined,
    carbs_g: body.carbs_g != null ? Number(body.carbs_g) : undefined,
    fiber_g: body.fiber_g != null ? Number(body.fiber_g) : undefined,
  };

  if (patch.grams != null && patch.kcal == null) {
    const scaled = applyPortionMath(
      {
        grams: Number(current.grams),
        kcal: Number(current.kcal),
        protein_g: Number(current.protein_g),
        fat_g: Number(current.fat_g),
        carbs_g: Number(current.carbs_g),
        fiber_g: Number(current.fiber_g) || 0,
        per_100g,
        source,
      },
      patch.grams,
    );
    patch = { ...patch, ...scaled };
  }

  return json({ item: await updateMealItem(env.DB, user.id, id, patch) });
});

export const onRequestDelete = withUser(async ({ env, user, params }) => {
  const id = asPositiveId(params.id);
  const row = await env.DB.prepare(
    `SELECT meals.date as date FROM meal_items
     JOIN meals ON meals.id = meal_items.meal_id
     WHERE meal_items.id = ? AND meal_items.user_id = ?`,
  )
    .bind(id, user.id)
    .first<{ date: string }>();
  await deleteMealItem(env.DB, user.id, id);
  if (row?.date) {
    await refreshHabits(env.DB, user.id, row.date);
  }
  return json({ ok: true });
});
