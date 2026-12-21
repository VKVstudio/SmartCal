import { json, withUser } from "../lib/handler";
import { HttpError, readJson } from "../lib/http";
import { userToday } from "../lib/store";
import { requireDate } from "../lib/validate";

export const onRequestGet = withUser(async ({ env, user }) => {
  const rows = await env.DB.prepare(
    "SELECT id, date, measured_at, weight_kg FROM weight_logs WHERE user_id = ? ORDER BY date ASC, id ASC",
  )
    .bind(user.id)
    .all();
  return json({ weights: rows.results ?? [] });
});

export const onRequestPost = withUser(async ({ request, env, user }) => {
  const body = await readJson<{ weight_kg?: number; date?: string }>(request);
  const weight = Number(body.weight_kg);
  if (!Number.isFinite(weight) || weight < 30 || weight > 300) {
    throw new HttpError("Укажите вес в килограммах", 400);
  }
  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  const date = requireDate(body.date, today);
  const now = new Date().toISOString();
  await env.DB.prepare("INSERT INTO weight_logs (user_id, measured_at, date, weight_kg) VALUES (?, ?, ?, ?)")
    .bind(user.id, now, date, weight)
    .run();
  const latest = await env.DB.prepare(
    "SELECT weight_kg FROM weight_logs WHERE user_id = ? ORDER BY date DESC, id DESC LIMIT 1",
  )
    .bind(user.id)
    .first<{ weight_kg: number }>();
  await env.DB.prepare("UPDATE users SET weight_kg = ? WHERE id = ?")
    .bind(latest?.weight_kg ?? weight, user.id)
    .run();
  return json({ ok: true, date, weight_kg: weight, profile_weight_kg: latest?.weight_kg ?? weight });
});
