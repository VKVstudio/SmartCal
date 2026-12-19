import { json, withUser } from "../lib/handler";
import { HttpError, readJson } from "../lib/http";
import { getUserById, publicUser } from "../lib/auth";
import { sanitizeText } from "../lib/validate";

export const onRequestGet = withUser(async ({ user }) => json({ user }));

export const onRequestPut = withUser(async ({ request, env, user }) => {
  const body = await readJson<Record<string, unknown>>(request);
  const display = sanitizeText(body.display_name, 40) || user.display_name;
  const height = body.height_cm == null || body.height_cm === "" ? user.height_cm : Number(body.height_cm);
  const birth = body.birth_year == null || body.birth_year === "" ? user.birth_year : Number(body.birth_year);
  const weight = body.weight_kg == null || body.weight_kg === "" ? user.weight_kg : Number(body.weight_kg);
  const sex = typeof body.sex === "string" ? body.sex : user.sex;
  if (height != null && (height < 120 || height > 230)) throw new HttpError("Проверьте рост", 400);
  if (weight != null && (weight < 30 || weight > 300)) throw new HttpError("Проверьте вес", 400);
  const onboarding = body.onboarding_complete == null ? user.onboarding_complete : Boolean(body.onboarding_complete);
  await env.DB.prepare(
    `UPDATE users SET display_name=?, height_cm=?, birth_year=?, sex=?, weight_kg=?, onboarding_complete=? WHERE id=?`,
  )
    .bind(display, height, birth, sex, weight, onboarding ? 1 : 0, user.id)
    .run();
  const row = await getUserById(env.DB, user.id);
  return json({ user: publicUser(row!) });
});
