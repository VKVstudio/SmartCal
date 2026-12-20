import { isIsoDate } from "../../../shared/nutrition";
import { json, toErrorResponse } from "../../lib/handler";
import { HttpError, readJson } from "../../lib/http";
import type { Env } from "../../lib/env";
import { enforceSyncRateLimit } from "../../lib/ratelimit";
import { userToday } from "../../lib/store";

export interface ActivityPayload {
  date?: string;
  steps?: number | null;
  active_minutes?: number | null;
  resting_hr?: number | null;
  stress_score?: number | null;
  sleep_minutes?: number | null;
  sleep_quality?: number | null;
  source?: string;
}

export async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function clampOpt(val: unknown, min: number, max: number): number | null {
  if (val == null || val === "") return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  if (n < min || n > max) return null;
  return Math.round(n);
}

export async function upsertActivityMetrics(
  db: D1Database,
  userId: number,
  date: string,
  body: ActivityPayload,
  defaultSource = "webhook",
) {
  const steps = clampOpt(body.steps, 0, 100000);
  const active_minutes = clampOpt(body.active_minutes, 0, 720);
  const resting_hr = clampOpt(body.resting_hr, 30, 150);
  const stress_score = clampOpt(body.stress_score, 0, 100);
  const sleep_minutes = clampOpt(body.sleep_minutes, 0, 1080);
  const sleep_quality = clampOpt(body.sleep_quality, 1, 5);
  const source = typeof body.source === "string" && body.source.trim() ? body.source.trim().slice(0, 40) : defaultSource;

  if (
    steps == null &&
    active_minutes == null &&
    resting_hr == null &&
    stress_score == null &&
    sleep_minutes == null &&
    sleep_quality == null
  ) {
    throw new HttpError("Не переданы корректные показатели активности или сна", 400);
  }

  await db
    .prepare(
      `INSERT INTO daily_metrics (user_id, date, steps, active_minutes, resting_hr, stress_score, sleep_minutes, sleep_quality, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, date) DO UPDATE SET
         steps = COALESCE(excluded.steps, daily_metrics.steps),
         active_minutes = COALESCE(excluded.active_minutes, daily_metrics.active_minutes),
         resting_hr = COALESCE(excluded.resting_hr, daily_metrics.resting_hr),
         stress_score = COALESCE(excluded.stress_score, daily_metrics.stress_score),
         sleep_minutes = COALESCE(excluded.sleep_minutes, daily_metrics.sleep_minutes),
         sleep_quality = COALESCE(excluded.sleep_quality, daily_metrics.sleep_quality),
         source = COALESCE(excluded.source, daily_metrics.source)`,
    )
    .bind(userId, date, steps, active_minutes, resting_hr, stress_score, sleep_minutes, sleep_quality, source)
    .run();

  return db
    .prepare(
      "SELECT date, steps, active_minutes, resting_hr, stress_score, sleep_minutes, sleep_quality, source FROM daily_metrics WHERE user_id = ? AND date = ?",
    )
    .bind(userId, date)
    .first();
}

export async function resolveUserIdByToken(db: D1Database, authHeader: string | null): Promise<number | null> {
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  const raw = authHeader.slice(7).trim();
  if (raw.length < 16) return null;
  const hash = await sha256Hex(raw);
  const row = await db
    .prepare("SELECT user_id FROM sync_tokens WHERE token_hash = ?")
    .bind(hash)
    .first<{ user_id: number }>();
  return row ? Number(row.user_id) : null;
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  try {
    const userId = await resolveUserIdByToken(env.DB, request.headers.get("authorization"));
    if (!userId) throw new HttpError("Неверный или отсутствующий токен синхронизации", 401);
    await enforceSyncRateLimit(env.DB, userId, 60);

    const body = await readJson<ActivityPayload>(request);
    const today = await userToday(env.DB, userId, env.APP_TIMEZONE || "Asia/Yerevan");
    const date = body.date && isIsoDate(body.date) ? body.date : today;
    const saved = await upsertActivityMetrics(env.DB, userId, date, body, "webhook");
    return json({ ok: true, date, metrics: saved });
  } catch (err) {
    return toErrorResponse(err);
  }
};
