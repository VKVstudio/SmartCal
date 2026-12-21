import { readFileSync } from "node:fs";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { computeSleepSessionMinutes, parseSleepDurationToMinutes, resolveUserIdByToken, sha256Hex, upsertActivityMetrics } from "../functions/api/sync/activity";
import { enforceSyncRateLimit } from "../functions/lib/ratelimit";
import { computeCycleStatus, startFromCycleDay } from "../shared/cycle";

function createD1Adapter(sqlite: Database.Database): D1Database {
  const wrap = (sql: string, bound: unknown[] = []) => ({
    bind(...args: unknown[]) {
      return wrap(sql, args);
    },
    async run() {
      const info = sqlite.prepare(sql).run(...bound);
      return { success: true, meta: { changes: info.changes, last_row_id: Number(info.lastInsertRowid) } };
    },
    async first<T = Record<string, unknown>>() {
      return (sqlite.prepare(sql).get(...bound) as T | undefined) ?? null;
    },
    async all<T = Record<string, unknown>>() {
      return { results: sqlite.prepare(sql).all(...bound) as T[] };
    },
  });
  return {
    prepare(sql: string) {
      return wrap(sql);
    },
  } as unknown as D1Database;
}

describe("phase 5 cycle auto-phase and sync token isolation", () => {
  it("computes cycle day and phases deterministically", () => {
    const start = "2026-12-01";
    expect(computeCycleStatus(start, 28, "2026-12-01")?.phase).toBe("menstrual");
    expect(computeCycleStatus(start, 28, "2026-12-05")?.day).toBe(5);
    expect(computeCycleStatus(start, 28, "2026-12-08")?.phase).toBe("follicular");
    expect(computeCycleStatus(start, 28, "2026-12-14")?.phase).toBe("ovulation");
    expect(computeCycleStatus(start, 28, "2026-12-22")?.phase).toBe("luteal");
    expect(startFromCycleDay("2026-12-10", 5)).toBe("2026-12-06");
  });

  it("isolates Bearer sync tokens strictly per user_id and validates ranges", async () => {
    const sqlite = new Database(":memory:");
    sqlite.exec(readFileSync("migrations/0001_init.sql", "utf8"));
    sqlite.exec(readFileSync("migrations/0002_nutrition_source.sql", "utf8"));
    sqlite.exec(readFileSync("migrations/0003_modules_medical_users.sql", "utf8"));
    sqlite.exec(readFileSync("migrations/0004_workout_checks_state.sql", "utf8"));
    sqlite.exec(readFileSync("migrations/0005_satiety_profile.sql", "utf8"));
    sqlite.exec(readFileSync("migrations/0006_weather_and_overrides.sql", "utf8"));
    sqlite.exec(readFileSync("migrations/0007_meal_chronology.sql", "utf8"));
    sqlite.exec(readFileSync("migrations/0008_cycle_sync_activity.sql", "utf8"));

    sqlite.exec(`
      INSERT INTO users (id, username, display_name, pin_hash, onboarding_complete, created_at)
      VALUES (1, 'u1', 'Первый', 'h1', 1, 'now'), (2, 'u2', 'Второй', 'h2', 1, 'now');
    `);
    const db = createD1Adapter(sqlite);
    const tokenA = "sc_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const tokenB = "sc_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    sqlite.prepare("INSERT INTO sync_tokens (user_id, token_hash, created_at) VALUES (?, ?, 'now')").run(1, await sha256Hex(tokenA));
    sqlite.prepare("INSERT INTO sync_tokens (user_id, token_hash, created_at) VALUES (?, ?, 'now')").run(2, await sha256Hex(tokenB));

    expect(await resolveUserIdByToken(db, `Bearer ${tokenA}`)).toBe(1);
    expect(await resolveUserIdByToken(db, `Bearer ${tokenB}`)).toBe(2);
    expect(await resolveUserIdByToken(db, "Bearer wrong_token_123456")).toBeNull();

    await upsertActivityMetrics(db, 1, "2026-12-21", {
      steps: 8500,
      resting_hr: 60,
      stress_score: 32,
      sleep_minutes: 420,
      sleep_quality: 4,
    });
    const u1Row = sqlite.prepare("SELECT steps, resting_hr, stress_score, sleep_minutes FROM daily_metrics WHERE user_id = 1").get() as Record<string, number>;
    const u2Row = sqlite.prepare("SELECT steps FROM daily_metrics WHERE user_id = 2").get();
    expect(u1Row.steps).toBe(8500);
    expect(u1Row.resting_hr).toBe(60);
    expect(u1Row.stress_score).toBe(32);
    expect(u1Row.sleep_minutes).toBe(420);
    expect(u2Row).toBeUndefined();

    // Out-of-range values rejected
    await expect(
      upsertActivityMetrics(db, 1, "2026-12-21", { resting_hr: 400 }),
    ).rejects.toThrow();

    // Rate limit enforces maxPerHour per user_id
    await enforceSyncRateLimit(db, 1, 2);
    await enforceSyncRateLimit(db, 1, 2);
    await expect(enforceSyncRateLimit(db, 1, 2)).rejects.toThrow(/Слишком много/);
    // User 2 is unaffected by user 1's rate limit
    await expect(enforceSyncRateLimit(db, 2, 2)).resolves.toBeUndefined();

    sqlite.close();
  });

  it("computes Sleep as Android session duration with pause subtraction", () => {
    const start = "2026-12-21T00:00:00.000Z";
    const stop = Date.parse("2026-12-21T07:20:00.000Z");
    expect(computeSleepSessionMinutes(start, stop, 0, null)).toBe(440);
    expect(computeSleepSessionMinutes(start, stop, 15 * 60_000, null)).toBe(425);
    expect(computeSleepSessionMinutes(start, stop, 0, "2026-12-21T07:05:00.000Z")).toBe(425);
    expect(computeSleepSessionMinutes(null, stop)).toBe(0);
    expect(computeSleepSessionMinutes("2026-12-21T09:00:00.000Z", stop)).toBe(0);
  });

  it("parses MacroDroid stopwatch sleep_duration strings and raw seconds", () => {
    expect(parseSleepDurationToMinutes("07:25:10")).toBe(445);
    expect(parseSleepDurationToMinutes("00:45:30")).toBe(46);
    expect(parseSleepDurationToMinutes("45:00")).toBe(45);
    expect(parseSleepDurationToMinutes("26700")).toBe(445);
    expect(parseSleepDurationToMinutes(26700)).toBe(445);
    expect(parseSleepDurationToMinutes("00:00:12")).toBe(0);
    expect(parseSleepDurationToMinutes("")).toBeNull();
    expect(parseSleepDurationToMinutes("invalid")).toBeNull();
  });
});
