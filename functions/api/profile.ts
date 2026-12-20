import { getUserById, publicUser } from "../lib/auth";
import { json, withUser } from "../lib/handler";
import { HttpError, readJson } from "../lib/http";
import { userToday } from "../lib/store";
import { sanitizeText } from "../lib/validate";

export const onRequestGet = withUser(async ({ user }) => json({ user }));

export const onRequestPut = withUser(async ({ request, env, user }) => {
  const body = await readJson<Record<string, unknown>>(request);
  const display = sanitizeText(body.display_name, 40) || user.display_name;
  const height = body.height_cm == null || body.height_cm === "" ? user.height_cm : Number(body.height_cm);
  const birth = body.birth_year == null || body.birth_year === "" ? user.birth_year : Number(body.birth_year);
  const weight = body.weight_kg == null || body.weight_kg === "" ? user.weight_kg : Number(body.weight_kg);
  const sex =
    typeof body.sex === "string" && ["male", "female", "other"].includes(body.sex)
      ? body.sex
      : user.sex;

  if (height != null && (!Number.isFinite(height) || height < 120 || height > 230)) {
    throw new HttpError("Проверьте рост (120–230 см)", 400);
  }
  if (weight != null && (!Number.isFinite(weight) || weight < 30 || weight > 300)) {
    throw new HttpError("Проверьте вес (30–300 кг)", 400);
  }
  if (birth != null && (!Number.isFinite(birth) || birth < 1920 || birth > 2016)) {
    throw new HttpError("Проверьте год рождения", 400);
  }

  const onboarding = body.onboarding_complete == null ? user.onboarding_complete : Boolean(body.onboarding_complete);
  await env.DB.prepare(
    `UPDATE users SET display_name=?, height_cm=?, birth_year=?, sex=?, weight_kg=?, onboarding_complete=? WHERE id=?`,
  )
    .bind(display, height, birth, sex, weight, onboarding ? 1 : 0, user.id)
    .run();

  // Keep Progress weight chart in sync with profile weight automatically
  if (weight != null && weight !== user.weight_kg) {
    const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
    await env.DB.prepare(
      "INSERT INTO weight_logs (user_id, measured_at, date, weight_kg) VALUES (?, ?, ?, ?)",
    )
      .bind(user.id, new Date().toISOString(), today, weight)
      .run();
  }

  const row = await getUserById(env.DB, user.id);
  return json({ user: publicUser(row!) });
});
