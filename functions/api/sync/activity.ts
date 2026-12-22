import { isIsoDate } from "../../../shared/nutrition";
import { json, toErrorResponse } from "../../lib/handler";
import { HttpError, readJson } from "../../lib/http";
import type { Env } from "../../lib/env";
import { enforceSyncRateLimit } from "../../lib/ratelimit";
import { userToday } from "../../lib/store";

export interface ActivityPayload {
  date?: string;
  event?: string;
  value1?: string | number | null;
  value2?: string | number | null;
  steps?: number | null;
  active_minutes?: number | null;
  resting_hr?: number | null;
  stress_score?: number | null;
  sleep_minutes?: number | null;
  sleep_hours?: number | string | null;
  sleep_duration?: string | number | null;
  sleep_quality?: number | null;
  source?: string;
}

/**
 * Parses MacroDroid stopwatch strings ("HH:MM:SS.mmm", "MM:SS.mmm"),
 * duration strings ("7h 30m", "7ч 30м", "7 ч 30 мин"), or raw seconds into rounded minutes.
 */
export function parseSleepDurationToMinutes(raw: unknown): number | null {
  if (raw == null) return null;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw < 0) return null;
    const mins = Math.round(raw / 60);
    return mins <= 1080 ? mins : null;
  }
  const s = String(raw).trim();
  if (!s) return null;
  const hms = s.match(/^(\d{1,2})\s*:\s*(\d{1,2})\s*:\s*(\d{1,2}(?:[.,]\d+)?)$/);
  if (hms) {
    const h = Number(hms[1]);
    const m = Number(hms[2]);
    const sec = Number(hms[3].replace(",", "."));
    const mins = Math.round(h * 60 + m + sec / 60);
    return Number.isFinite(mins) && mins >= 0 && mins <= 1080 ? mins : null;
  }
  const ms = s.match(/^(\d{1,4})\s*:\s*(\d{1,2}(?:[.,]\d+)?)$/);
  if (ms) {
    const m = Number(ms[1]);
    const sec = Number(ms[2].replace(",", "."));
    const mins = Math.round(m + sec / 60);
    return Number.isFinite(mins) && mins >= 0 && mins <= 1080 ? mins : null;
  }
  const hmText = s.match(
    /^(?:(\d+(?:[.,]\d+)?)\s*(?:h|hr|hrs|hour|hours|ч|час(?:а|ов)?))?\s*(?:(\d+(?:[.,]\d+)?)\s*(?:m|min|mins|minute|minutes|м|мин(?:ут(?:а|ы)?)?))?$/iu,
  );
  if (hmText && (hmText[1] != null || hmText[2] != null)) {
    const hours = hmText[1] != null ? Number(hmText[1].replace(",", ".")) : 0;
    const minsPart = hmText[2] != null ? Number(hmText[2].replace(",", ".")) : 0;
    const total = Math.round(hours * 60 + minsPart);
    return Number.isFinite(total) && total >= 0 && total <= 1080 ? total : null;
  }
  const numeric = Number(s.replace(/\s+/g, "").replace(",", "."));
  if (Number.isFinite(numeric) && numeric >= 0) {
    const mins = Math.round(numeric / 60);
    return mins <= 1080 ? mins : null;
  }
  return null;
}

export function parseSleepHoursToMinutes(raw: unknown): number | null {
  if (raw == null || raw === "") return null;
  const n = typeof raw === "number" ? raw : Number(String(raw).trim().replace(/\s+/g, "").replace(",", "."));
  if (!Number.isFinite(n) || n < 0.3 || n > 18) return null;
  return Math.round(n * 60);
}

export function computeSleepSessionMinutes(
  startedAtIso: string | null | undefined,
  stoppedAtMs: number,
  pausedMs = 0,
  pausedAtIso: string | null = null,
): number {
  if (!startedAtIso || !Number.isFinite(stoppedAtMs)) return 0;
  const startMs = Date.parse(startedAtIso);
  if (!Number.isFinite(startMs)) return 0;
  const extraPauseMs =
    pausedAtIso && Number.isFinite(Date.parse(pausedAtIso))
      ? Math.max(0, stoppedAtMs - Date.parse(pausedAtIso))
      : 0;
  const effectiveMs = stoppedAtMs - startMs - Math.max(0, Number(pausedMs) || 0) - extraPauseMs;
  if (effectiveMs <= 0) return 0;
  return Math.round(effectiveMs / 60_000);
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
  const sleep_minutes =
    clampOpt(body.sleep_minutes, 0, 1080) ??
    parseSleepHoursToMinutes(body.sleep_hours) ??
    parseSleepDurationToMinutes(body.sleep_duration);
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

export async function resolveUserIdFromRequest(db: D1Database, request: Request): Promise<number | null> {
  const fromHeader = await resolveUserIdByToken(db, request.headers.get("authorization"));
  if (fromHeader) return fromHeader;
  const queryToken = new URL(request.url).searchParams.get("token")?.trim() || "";
  if (queryToken.length < 16) return null;
  const hash = await sha256Hex(queryToken);
  const row = await db
    .prepare("SELECT user_id FROM sync_tokens WHERE token_hash = ?")
    .bind(hash)
    .first<{ user_id: number }>();
  return row ? Number(row.user_id) : null;
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  try {
    const userId = await resolveUserIdFromRequest(env.DB, request);
    if (!userId) throw new HttpError("Неверный или отсутствующий токен синхронизации", 401);
    await enforceSyncRateLimit(env.DB, userId, 60);

    const body = await readJson<ActivityPayload>(request);
    const today = await userToday(env.DB, userId, env.APP_TIMEZONE || "Asia/Yerevan");

    if (typeof body.event === "string" && body.event.trim()) {
      const event = body.event.trim().toLowerCase();
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();

      if (event === "sleep_tracking_started") {
        await env.DB.prepare(
          `INSERT INTO sleep_webhook_state (user_id, started_at, paused_at, paused_ms, updated_at)
           VALUES (?, ?, NULL, 0, ?)
           ON CONFLICT(user_id) DO UPDATE SET
             started_at = excluded.started_at,
             paused_at = NULL,
             paused_ms = 0,
             updated_at = excluded.updated_at`,
        )
          .bind(userId, nowIso, nowIso)
          .run();
        return json({ ok: true, event, started_at: nowIso });
      }

      if (event === "sleep_tracking_paused") {
        await env.DB.prepare(
          "UPDATE sleep_webhook_state SET paused_at = COALESCE(paused_at, ?), updated_at = ? WHERE user_id = ? AND started_at IS NOT NULL",
        )
          .bind(nowIso, nowIso, userId)
          .run();
        return json({ ok: true, event });
      }

      if (event === "sleep_tracking_resumed") {
        const st = await env.DB.prepare("SELECT paused_at, paused_ms FROM sleep_webhook_state WHERE user_id = ?")
          .bind(userId)
          .first<{ paused_at: string | null; paused_ms: number }>();
        if (st?.paused_at) {
          const added = Math.max(0, nowMs - Date.parse(st.paused_at));
          await env.DB.prepare("UPDATE sleep_webhook_state SET paused_at = NULL, paused_ms = ?, updated_at = ? WHERE user_id = ?")
            .bind((Number(st.paused_ms) || 0) + added, nowIso, userId)
            .run();
        }
        return json({ ok: true, event });
      }

      if (event === "sleep_tracking_stopped") {
        const st = await env.DB.prepare(
          "SELECT started_at, paused_at, paused_ms FROM sleep_webhook_state WHERE user_id = ?",
        )
          .bind(userId)
          .first<{ started_at: string | null; paused_at: string | null; paused_ms: number }>();
        await env.DB.prepare(
          "UPDATE sleep_webhook_state SET started_at = NULL, paused_at = NULL, paused_ms = 0, updated_at = ? WHERE user_id = ?",
        )
          .bind(nowIso, userId)
          .run();

        const computedMinutes = computeSleepSessionMinutes(st?.started_at, nowMs, st?.paused_ms ?? 0, st?.paused_at ?? null);
        const fallbackMinutes =
          clampOpt(body.sleep_minutes, 20, 1080) ??
          parseSleepHoursToMinutes(body.sleep_hours) ??
          parseSleepDurationToMinutes(body.sleep_duration ?? body.value1 ?? body.value2);
        const minutes = computedMinutes >= 20 ? computedMinutes : fallbackMinutes ?? computedMinutes;
        if (minutes >= 20 && minutes <= 1080) {
          const existingRow = await env.DB.prepare(
            "SELECT sleep_minutes FROM daily_metrics WHERE user_id = ? AND date = ?",
          )
            .bind(userId, today)
            .first<{ sleep_minutes: number | null }>();
          const existingMinutes =
            existingRow?.sleep_minutes != null && Number(existingRow.sleep_minutes) > 0
              ? Number(existingRow.sleep_minutes)
              : 0;
          const totalMinutes = Math.min(1080, existingMinutes + minutes);
          await upsertActivityMetrics(
            env.DB,
            userId,
            today,
            { sleep_minutes: totalMinutes, source: "sleep_as_android" },
            "sleep_as_android",
          );
          await env.DB.prepare("DELETE FROM coach_cache WHERE user_id = ?").bind(userId).run().catch(() => {});
          return json({ ok: true, event, date: today, sleep_minutes: totalMinutes, session_minutes: minutes });
        }
        return json({ ok: true, event, ignored: true, minutes });
      }

      return json({ ok: true, event, ignored: event !== "test" });
    }

    const date = body.date && isIsoDate(body.date) ? body.date : today;
    let payload: ActivityPayload = body;
    if ((body.sleep_duration != null || body.sleep_hours != null) && body.sleep_minutes == null) {
      const parsedMin = parseSleepHoursToMinutes(body.sleep_hours) ?? parseSleepDurationToMinutes(body.sleep_duration);
      const hasOtherMetrics =
        body.steps != null ||
        body.active_minutes != null ||
        body.resting_hr != null ||
        body.stress_score != null ||
        body.sleep_quality != null;
      if (parsedMin != null && parsedMin < 20 && !hasOtherMetrics) {
        return json({ ok: true, date, ignored: true, reason: "too_short", sleep_minutes: parsedMin });
      }
      if (parsedMin != null) {
        payload = { ...body, sleep_minutes: parsedMin };
      }
    }
    const saved = await upsertActivityMetrics(env.DB, userId, date, payload, "webhook");
    await env.DB.prepare("DELETE FROM coach_cache WHERE user_id = ?").bind(userId).run().catch(() => {});
    return json({ ok: true, date, metrics: saved });
  } catch (err) {
    return toErrorResponse(err);
  }
};
