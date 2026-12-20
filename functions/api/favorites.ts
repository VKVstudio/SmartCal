import { normalizeItem } from "../../shared/recognition";
import type { RecognitionItem } from "../../shared/types";
import { json, withUser } from "../lib/handler";
import { HttpError, readJson } from "../lib/http";
import { deleteFavorite, listFavorites, prepareMealItem, saveFavorite } from "../lib/store";
import { asPositiveId, requireMealType, sanitizeText } from "../lib/validate";

export const onRequestGet = withUser(async ({ env, user }) => {
  return json({ favorites: await listFavorites(env.DB, user.id) });
});

export const onRequestPost = withUser(async ({ request, env, user }) => {
  const body = await readJson<{ title?: string; meal_type?: string; items?: unknown[] }>(request);
  const title = sanitizeText(body.title, 80);
  const items = (Array.isArray(body.items) ? body.items : [])
    .map((it) => normalizeItem(it))
    .filter((it): it is RecognitionItem => it !== null)
    .map((it) => prepareMealItem(it) as RecognitionItem);
  if (!title || !items.length) throw new HttpError("Нужны название и список блюд", 400);
  const mealType = requireMealType(body.meal_type || "snack");
  return json({ favorites: await saveFavorite(env.DB, user.id, title, mealType, items) });
});

export const onRequestDelete = withUser(async ({ request, env, user }) => {
  const id = asPositiveId(new URL(request.url).searchParams.get("id") ?? undefined);
  await deleteFavorite(env.DB, user.id, id);
  return json({ ok: true, favorites: await listFavorites(env.DB, user.id) });
});
