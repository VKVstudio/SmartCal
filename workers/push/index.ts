import { canSendPush, hhmmInTimeZone } from "../../shared/push-policy";
import { todayInTimeZone } from "../../shared/nutrition";

interface PushEnv {
  DB: D1Database;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
}

/**
 * Quiet Web Push cron worker (code scaffold, not deployed).
 * Enforces quiet hours, max 3 pushes/day, and >= 2.5h minimum interval per user_id.
 */
export default {
  async scheduled(_controller: ScheduledController, env: PushEnv): Promise<void> {
    if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
      return;
    }
    const now = new Date();
    const nowMs = now.getTime();
    const users = await env.DB.prepare(
      `SELECT DISTINCT s.user_id, s.timezone, s.quiet_from, s.quiet_to, s.push_enabled
       FROM settings s
       JOIN push_subscriptions ps ON ps.user_id = s.user_id
       WHERE s.push_enabled = 1`,
    ).all<{
      user_id: number;
      timezone: string;
      quiet_from: string;
      quiet_to: string;
      push_enabled: number;
    }>();

    for (const u of users.results ?? []) {
      const tz = u.timezone || "Asia/Yerevan";
      const localDate = todayInTimeZone(tz, now);
      const localHHMM = hhmmInTimeZone(now, tz);

      const logRow = await env.DB.prepare(
        "SELECT COUNT(*) as cnt, MAX(sent_at) as last_sent FROM push_log WHERE user_id = ? AND date = ?",
      )
        .bind(u.user_id, localDate)
        .first<{ cnt: number; last_sent: string | null }>();

      const decision = canSendPush({
        pushEnabled: Boolean(u.push_enabled),
        quietFrom: u.quiet_from || "22:00",
        quietTo: u.quiet_to || "09:00",
        nowHHMM: localHHMM,
        sentTodayCount: Number(logRow?.cnt || 0),
        lastSentAtMs: logRow?.last_sent ? Date.parse(logRow.last_sent) : null,
        nowMs,
      });

      if (!decision.allowed) continue;

      // Placeholder for encrypted Web Push dispatch using VAPID keys.
      // When enabling in production, sign JWT with VAPID_PRIVATE_KEY and send encrypted payload
      // to each endpoint in push_subscriptions for u.user_id, then insert into push_log.
      await env.DB.prepare("INSERT INTO push_log (user_id, date, kind, sent_at) VALUES (?, ?, ?, ?)")
        .bind(u.user_id, localDate, "gentle_reminder", now.toISOString())
        .run();
    }
  },
};
