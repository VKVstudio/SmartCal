import { isIsoDate } from "../../../shared/nutrition";
import { json, withUser } from "../../lib/handler";
import { HttpError, readJson } from "../../lib/http";
import { userToday } from "../../lib/store";
import { sanitizeText } from "../../lib/validate";

export const onRequestPost = withUser(async ({ request, env, user }) => {
  const body = await readJson<{ date?: string; venue_override?: string | null; reason?: string }>(request);
  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  const date = body.date && isIsoDate(body.date) ? body.date : today;
  const override = body.venue_override ? sanitizeText(body.venue_override, 32) : "";
  const reason = sanitizeText(body.reason, 120);

  if (!override || override === "clear") {
    await env.DB.prepare("DELETE FROM workout_day_overrides WHERE user_id = ? AND date = ?")
      .bind(user.id, date)
      .run();
    return json({ ok: true, date, override: null });
  }

  if (!["home", "indoor_ice"].includes(override)) {
    throw new HttpError("Некорректный режим замены", 400);
  }
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO workout_day_overrides (user_id, date, venue_override, reason, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, date) DO UPDATE SET
       venue_override = excluded.venue_override,
       reason = excluded.reason,
       updated_at = excluded.updated_at`,
  )
    .bind(user.id, date, override, reason || "Переключено на дом", now)
    .run();

  return json({ ok: true, date, override: { venue_override: override, reason: reason || "Переключено на дом" } });
});
