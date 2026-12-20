import { json, withUser } from "../lib/handler";
import { HttpError, readJson } from "../lib/http";
import { refreshHabits, userToday } from "../lib/store";
import { requireDate } from "../lib/validate";

export const onRequestGet = withUser(async ({ request, env, user }) => {
  const url = new URL(request.url);
  const fromParam = url.searchParams.get("from");
  const toParam = url.searchParams.get("to");
  const from = fromParam ? requireDate(fromParam, "") : null;
  const to = toParam ? requireDate(toParam, "") : null;
  let query = "SELECT date, steps FROM daily_metrics WHERE user_id = ?";
  const binds: Array<string | number> = [user.id];
  if (from) {
    query += " AND date >= ?";
    binds.push(from);
  }
  if (to) {
    query += " AND date <= ?";
    binds.push(to);
  }
  query += " ORDER BY date ASC";
  const rows = await env.DB.prepare(query).bind(...binds).all();
  return json({ steps: rows.results ?? [] });
});

export const onRequestPost = withUser(async ({ request, env, user }) => {
  const body = await readJson<{ steps?: number; date?: string }>(request);
  const steps = Math.round(Number(body.steps));
  if (!Number.isFinite(steps) || steps < 0 || steps > 100000) {
    throw new HttpError("Укажите шаги за день", 400);
  }
  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  const date = requireDate(body.date, today);
  await env.DB.prepare(
    `INSERT INTO daily_metrics (user_id, date, steps) VALUES (?, ?, ?)
     ON CONFLICT(user_id, date) DO UPDATE SET steps = excluded.steps`,
  )
    .bind(user.id, date, steps)
    .run();
  await refreshHabits(env.DB, user.id, date);
  return json({ ok: true, date, steps });
});
