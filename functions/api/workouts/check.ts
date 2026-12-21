import { isIsoDate } from "../../../shared/nutrition";
import { json, withUser } from "../../lib/handler";
import { HttpError, readJson } from "../../lib/http";
import { refreshHabits, setWorkoutCheck } from "../../lib/store";
import { sanitizeText } from "../../lib/validate";

export const onRequestPost = withUser(async ({ request, env, user }) => {
  const body = await readJson<{
    week_start?: string;
    day_index?: number;
    item_id?: string;
    done?: boolean;
    date?: string;
  }>(request);

  const weekStart = sanitizeText(body.week_start, 10);
  if (!isIsoDate(weekStart)) {
    throw new HttpError("Некорректная дата недели", 400);
  }
  const dayIndex = Number(body.day_index);
  if (!Number.isInteger(dayIndex) || dayIndex < 0 || dayIndex > 6) {
    throw new HttpError("Некорректный индекс дня", 400);
  }
  const itemId = sanitizeText(body.item_id, 120);
  if (!itemId) {
    throw new HttpError("Не указан идентификатор упражнения", 400);
  }
  const done = body.done !== false;
  const checks = await setWorkoutCheck(env.DB, user.id, weekStart, dayIndex, itemId, done);
  if (body.date && isIsoDate(body.date)) {
    await refreshHabits(env.DB, user.id, body.date);
  }
  await env.DB.prepare("DELETE FROM coach_cache WHERE user_id = ?").bind(user.id).run().catch(() => {});
  return json({ ok: true, checks });
});
