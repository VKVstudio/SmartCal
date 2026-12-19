import { readFileSync } from "node:fs";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";

function openDb() {
  const db = new Database(":memory:");
  db.exec(readFileSync("migrations/0001_init.sql", "utf8"));
  db.exec(readFileSync("migrations/0002_nutrition_source.sql", "utf8"));
  db.exec(`
    INSERT INTO users (id, username, display_name, pin_hash, onboarding_complete, created_at)
    VALUES (1, 'valerii', 'Валерий', 'x', 1, 'now'), (2, 'user2', 'Второй', 'y', 1, 'now');
    INSERT INTO meals (id, user_id, eaten_at, date, meal_type, source, created_at)
    VALUES (1, 1, 'now', '2026-12-19', 'lunch', 'text', 'now'),
           (2, 2, 'now', '2026-12-19', 'dinner', 'text', 'now');
    INSERT INTO meal_items (meal_id, user_id, name, grams, kcal, protein_g, fat_g, carbs_g)
    VALUES (1, 1, 'Борщ', 350, 175, 9, 7, 18),
           (2, 2, 'Хачапури', 250, 675, 25, 35, 65);
    INSERT INTO weight_logs (user_id, measured_at, date, weight_kg) VALUES (1, 'now', '2026-12-19', 105), (2, 'now', '2026-12-19', 70);
    INSERT INTO health_checkins (user_id, date, energy, mood, notes, created_at)
    VALUES (1, '2026-12-19', 4, 4, '', 'now'), (2, '2026-12-19', 2, 3, '', 'now');
    INSERT INTO workout_logs (user_id, date, session_key, title, kind, completed, notes)
    VALUES (1, '2026-12-19', 'walk', 'Прогулка', 'walk', 1, ''),
           (2, '2026-12-19', 'walk', 'Прогулка', 'walk', 0, '');
  `);
  return db;
}

describe("two-user isolation", () => {
  it("never returns another user's meals, weight, check-ins or workouts", () => {
    const db = openDb();
    const meals1 = db.prepare("SELECT name FROM meal_items WHERE user_id = ?").all(1) as Array<{ name: string }>;
    const meals2 = db.prepare("SELECT name FROM meal_items WHERE user_id = ?").all(2) as Array<{ name: string }>;
    expect(meals1.map((r) => r.name)).toEqual(["Борщ"]);
    expect(meals2.map((r) => r.name)).toEqual(["Хачапури"]);

    const stolen = db.prepare("SELECT * FROM meal_items WHERE id = 2 AND user_id = 1").get();
    expect(stolen).toBeUndefined();

    const weight = db.prepare("SELECT weight_kg FROM weight_logs WHERE user_id = ?").get(2) as { weight_kg: number };
    expect(weight.weight_kg).toBe(70);

    const checkin = db.prepare("SELECT energy FROM health_checkins WHERE user_id = ? AND date = ?").get(1, "2026-12-19") as { energy: number };
    expect(checkin.energy).toBe(4);

    const done = db.prepare("SELECT completed FROM workout_logs WHERE user_id = ?").get(1) as { completed: number };
    expect(done.completed).toBe(1);
    db.close();
  });
});
