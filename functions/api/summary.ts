import { json, withUser } from "../lib/handler";
import { getSummary, userToday } from "../lib/store";
import { requireDate } from "../lib/validate";

export const onRequestGet = withUser(async ({ request, env, user }) => {
  const url = new URL(request.url);
  const fallbackTz = env.APP_TIMEZONE || "Asia/Yerevan";
  const today = await userToday(env.DB, user.id, fallbackTz);
  const date = requireDate(url.searchParams.get("date"), today);
  const summary = await getSummary(env.DB, user.id, date, fallbackTz);
  const [metricSleep, checkinSleep] = await Promise.all([
    env.DB.prepare("SELECT sleep_minutes FROM daily_metrics WHERE user_id = ? AND date = ?")
      .bind(user.id, date)
      .first<{ sleep_minutes: number | null }>()
      .catch(() => null),
    env.DB.prepare("SELECT sleep_hours FROM health_checkins WHERE user_id = ? AND date = ?")
      .bind(user.id, date)
      .first<{ sleep_hours: number | null }>()
      .catch(() => null),
  ]);
  const sleepMinutes =
    metricSleep?.sleep_minutes != null && Number(metricSleep.sleep_minutes) > 0
      ? Number(metricSleep.sleep_minutes)
      : null;
  const checkinHours =
    checkinSleep?.sleep_hours != null && Number(checkinSleep.sleep_hours) > 0
      ? Number(checkinSleep.sleep_hours)
      : null;
  const sleepHours = checkinHours ?? (sleepMinutes != null ? Math.round((sleepMinutes / 60) * 10) / 10 : null);
  return json({
    ...summary,
    sleep_minutes: sleepMinutes,
    sleep_hours: sleepHours,
  });
});
