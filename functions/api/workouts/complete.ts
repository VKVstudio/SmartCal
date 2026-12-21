import { json, withUser } from "../../lib/handler";
import { HttpError, readJson } from "../../lib/http";
import { completeWorkout, refreshHabits } from "../../lib/store";

export const onRequestPost = withUser(async ({ request, env, user }) => {
  const body = await readJson<{ id?: number; completed?: boolean }>(request);
  const id = Number(body.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError("Некорректная тренировка", 400);
  const log = await completeWorkout(env.DB, user.id, id, body.completed !== false);
  await refreshHabits(env.DB, user.id, log.date);
  await env.DB.prepare("DELETE FROM coach_cache WHERE user_id = ?").bind(user.id).run().catch(() => {});
  return json({ log });
});
