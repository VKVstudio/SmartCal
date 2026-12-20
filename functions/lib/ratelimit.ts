import { aiLimits, type Env } from "./env";
import { HttpError } from "./http";

/**
 * Atomic D1-backed rate limiter scoped strictly by user_id (or account id for auth).
 * Uses a single conditional upsert with RETURNING count to avoid race conditions.
 */
export async function enforceAiRateLimit(db: D1Database, userId: number, env: Env): Promise<void> {
  const { daily, perMinute } = aiLimits(env);
  const nowSec = Math.floor(Date.now() / 1000);

  await bumpBucketAtomic(
    db,
    userId,
    `min:${Math.floor(nowSec / 60)}`,
    60,
    perMinute,
    nowSec,
    "Слишком много запросов подряд. Подожди минуту и попробуй снова.",
  );

  const dayKey = new Date().toISOString().slice(0, 10);
  await bumpBucketAtomic(
    db,
    userId,
    `day:${dayKey}`,
    86400,
    daily,
    nowSec,
    `Достигнут дневной лимит разборов (${daily}). Можно записать вручную или продолжить завтра.`,
  );

  // Opportunistic cleanup of expired buckets (> 3 days old)
  if (nowSec % 10 === 0) {
    await db
      .prepare("DELETE FROM rate_limits WHERE window_start < ?")
      .bind(nowSec - 3 * 86400)
      .run()
      .catch(() => {});
  }
}

/** Brute-force throttle for login and password changes (10 attempts per 15 min). */
export async function enforceAuthRateLimit(db: D1Database, userId: number, scope: "login" | "pin"): Promise<void> {
  const nowSec = Math.floor(Date.now() / 1000);
  const windowSec = 15 * 60;
  const maxAttempts = scope === "login" ? 10 : 8;
  const bucket = `${scope}:${Math.floor(nowSec / windowSec)}`;
  await bumpBucketAtomic(
    db,
    userId,
    bucket,
    windowSec,
    maxAttempts,
    nowSec,
    "Слишком много попыток. Подожди 15 минут и попробуй снова.",
  );
}

/** Hourly throttle for Bearer-token activity sync webhook (60 requests per hour per user_id). */
export async function enforceSyncRateLimit(db: D1Database, userId: number, maxPerHour = 60): Promise<void> {
  const nowSec = Math.floor(Date.now() / 1000);
  const windowSec = 3600;
  const bucket = `sync:${Math.floor(nowSec / windowSec)}`;
  await bumpBucketAtomic(
    db,
    userId,
    bucket,
    windowSec,
    maxPerHour,
    nowSec,
    "Слишком много запросов синхронизации за час. Попробуй позже.",
  );
}

async function bumpBucketAtomic(
  db: D1Database,
  userId: number,
  bucket: string,
  windowSec: number,
  maxCount: number,
  nowSec: number,
  message: string,
): Promise<void> {
  const row = await db
    .prepare(
      `INSERT INTO rate_limits (user_id, bucket, count, window_start)
       VALUES (?, ?, 1, ?)
       ON CONFLICT(user_id, bucket) DO UPDATE SET
         count = CASE WHEN (? - rate_limits.window_start) >= ? THEN 1 ELSE rate_limits.count + 1 END,
         window_start = CASE WHEN (? - rate_limits.window_start) >= ? THEN ? ELSE rate_limits.window_start END
       RETURNING count`,
    )
    .bind(userId, bucket, nowSec, nowSec, windowSec, nowSec, windowSec, nowSec)
    .first<{ count: number }>();

  if (Number(row?.count ?? 0) > maxCount) {
    throw new HttpError(message, 429);
  }
}
