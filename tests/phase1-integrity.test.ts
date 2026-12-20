import { readFileSync } from "node:fs";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { listWorkoutChecks, saveFavorite, saveWorkoutPlan, setWorkoutCheck } from "../functions/lib/store";
import type { WorkoutPlanPayload } from "../shared/types";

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

function openTestDb() {
  const sqlite = new Database(":memory:");
  sqlite.exec(readFileSync("migrations/0001_init.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/0002_nutrition_source.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/0003_modules_medical_users.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/0004_workout_checks_state.sql", "utf8"));
  sqlite.exec(`
    INSERT INTO users (id, username, display_name, pin_hash, onboarding_complete, created_at)
    VALUES (1, 'user1', 'Первый', 'h1', 1, 'now'), (2, 'user2', 'Второй', 'h2', 1, 'now');
    INSERT INTO settings (user_id, kcal_target, protein_g, fat_g, carbs_g, steps_goal_min, steps_goal_max, maintenance_kcal)
    VALUES (1, 2000, 140, 65, 200, 7000, 10000, 2400),
           (2, 1800, 110, 60, 180, 6000, 9000, 2100);
  `);
  return { sqlite, db: createD1Adapter(sqlite) };
}

describe("phase 1 integrity", () => {
  it("persists workout checks toggle and isolates them per user_id", async () => {
    const { sqlite, db } = openTestDb();
    await setWorkoutCheck(db, 1, "2026-12-21", 0, "d0-walk", true);
    await setWorkoutCheck(db, 2, "2026-12-21", 0, "d0-walk", false);

    const u1 = await listWorkoutChecks(db, 1, "2026-12-21");
    const u2 = await listWorkoutChecks(db, 2, "2026-12-21");
    expect(u1).toHaveLength(1);
    expect(u1[0].done).toBe(true);
    expect(u2).toHaveLength(1);
    expect(u2[0].done).toBe(false);

    await setWorkoutCheck(db, 1, "2026-12-21", 0, "d0-walk", false);
    const u1After = await listWorkoutChecks(db, 1, "2026-12-21");
    expect(u1After[0].done).toBe(false);
    sqlite.close();
  });

  it("saveWorkoutPlan does not overwrite completed workout logs", async () => {
    const { sqlite, db } = openTestDb();
    const plan1: WorkoutPlanPayload = {
      week_start: "2026-12-21",
      title: "План 1",
      summary: "Сводка 1",
      days: [
        {
          date: "2026-12-21",
          weekday: "Пн",
          focus: "Ходьба",
          sessions: [{ key: "walk", title: "Старая прогулка", kind: "walk", duration_min: 30, notes: "спокойно" }],
        },
      ],
    };
    await saveWorkoutPlan(db, 1, plan1, "demo-local");
    sqlite.prepare("UPDATE workout_logs SET completed = 1 WHERE user_id = 1 AND session_key = 'walk'").run();

    const plan2: WorkoutPlanPayload = {
      ...plan1,
      title: "План 2",
      days: [
        {
          date: "2026-12-21",
          weekday: "Пн",
          focus: "Сила",
          sessions: [{ key: "walk", title: "Новая прогулка", kind: "walk", duration_min: 45, notes: "перезапись?" }],
        },
      ],
    };
    const saved = await saveWorkoutPlan(db, 1, plan2, "demo-local");
    const log = saved.logs.find((l) => l.session_key === "walk");
    expect(log?.completed).toBe(true);
    expect(log?.title).toBe("Старая прогулка");
    expect(log?.duration_min).toBe(30);
    sqlite.close();
  });

  it("saveFavorite upserts by title instead of creating duplicates", async () => {
    const { sqlite, db } = openTestDb();
    const item = {
      name: "Творог 5%",
      grams: 180,
      kcal: 218,
      protein_g: 28,
      fat_g: 9,
      carbs_g: 6,
      fiber_g: 0,
      per_100g: { kcal: 121, protein_g: 15.6, fat_g: 5, carbs_g: 3.3, fiber_g: 0 },
      source: "catalog" as const,
      kcal_warning: false,
      confidence: 0.9,
      notes: "",
    };
    await saveFavorite(db, 1, "Мой завтрак", "breakfast", [item]);
    const list = await saveFavorite(db, 1, "мой завтрак", "breakfast", [{ ...item, grams: 200 }]);
    expect(list).toHaveLength(1);
    expect(list[0].uses_count).toBe(2);
    expect(list[0].items[0].grams).toBe(200);
    sqlite.close();
  });
});
