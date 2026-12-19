import { json, withUser } from "../../lib/handler";
import { HttpError, readJson } from "../../lib/http";
import { getCheckin, refreshHabits, saveCheckin, userToday } from "../../lib/store";
import { clampScore, requireDate, sanitizeText } from "../../lib/validate";

export const onRequestGet = withUser(async ({ request, env, user }) => {
  const url = new URL(request.url);
  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  const date = requireDate(url.searchParams.get("date"), today);
  return json({ checkin: await getCheckin(env.DB, user.id, date) });
});

export const onRequestPost = withUser(async ({ request, env, user }) => {
  const body = await readJson<Record<string, unknown>>(request);
  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  const date = requireDate(body.date, today);
  const energy = clampScore(body.energy);
  const mood = clampScore(body.mood);
  if (energy == null || mood == null) throw new HttpError("Отметьте энергию и самочувствие", 400);
  const sleepHours = body.sleep_hours == null || body.sleep_hours === "" ? null : Number(body.sleep_hours);
  if (sleepHours != null && (!Number.isFinite(sleepHours) || sleepHours < 0 || sleepHours > 16)) {
    throw new HttpError("Проверьте часы сна", 400);
  }
  const checkin = await saveCheckin(env.DB, user.id, {
    date,
    energy,
    mood,
    sleep_hours: sleepHours,
    sleep_quality: clampScore(body.sleep_quality),
    soreness: clampScore(body.soreness),
    notes: sanitizeText(body.notes, 300),
  });
  await refreshHabits(env.DB, user.id, date);
  return json({ checkin });
});
