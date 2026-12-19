import { scaleItem } from "../../../shared/nutrition";
import { json, withUser } from "../../lib/handler";
import { HttpError, readJson } from "../../lib/http";
import { deleteMealItem, updateMealItem } from "../../lib/store";
import { asPositiveId, sanitizeText } from "../../lib/validate";

export const onRequestPatch = withUser(async ({ request, env, user, params }) => {
  const id = asPositiveId(params.id);
  const body = await readJson<{
    name?: string;
    grams?: number;
    kcal?: number;
    protein_g?: number;
    fat_g?: number;
    carbs_g?: number;
  }>(request);
  const current = await env.DB.prepare("SELECT * FROM meal_items WHERE id = ? AND user_id = ?")
    .bind(id, user.id)
    .first<Record<string, number | string>>();
  if (!current) throw new HttpError("Блюдо не найдено", 404);

  let patch = {
    name: body.name != null ? sanitizeText(body.name, 120) : undefined,
    grams: body.grams != null ? Number(body.grams) : undefined,
    kcal: body.kcal != null ? Number(body.kcal) : undefined,
    protein_g: body.protein_g != null ? Number(body.protein_g) : undefined,
    fat_g: body.fat_g != null ? Number(body.fat_g) : undefined,
    carbs_g: body.carbs_g != null ? Number(body.carbs_g) : undefined,
  };

  if (patch.grams != null && patch.kcal == null) {
    const scaled = scaleItem(
      {
        grams: Number(current.grams),
        kcal: Number(current.kcal),
        protein_g: Number(current.protein_g),
        fat_g: Number(current.fat_g),
        carbs_g: Number(current.carbs_g),
      },
      patch.grams,
    );
    patch = { ...patch, ...scaled };
  }

  return json({ item: await updateMealItem(env.DB, user.id, id, patch) });
});

export const onRequestDelete = withUser(async ({ env, user, params }) => {
  await deleteMealItem(env.DB, user.id, asPositiveId(params.id));
  return json({ ok: true });
});
