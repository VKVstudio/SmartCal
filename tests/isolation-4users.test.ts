import { readFileSync } from "node:fs";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";

function openDb() {
  const db = new Database(":memory:");
  db.exec(readFileSync("migrations/0001_init.sql", "utf8"));
  db.exec(readFileSync("migrations/0002_nutrition_source.sql", "utf8"));
  db.exec(readFileSync("migrations/0003_modules_medical_users.sql", "utf8"));
  db.exec(`
    INSERT INTO users (id, username, display_name, pin_hash, onboarding_complete, created_at)
    VALUES
      (1, 'valerii', 'Valerii', 'h1', 1, 'now'),
      (2, 'anzhela', 'Anzhela', 'h2', 1, 'now'),
      (3, 'sonya', 'Соня', 'h3', 1, 'now'),
      (4, 'anya', 'Аня', 'h4', 1, 'now');

    INSERT INTO meals (id, user_id, eaten_at, date, meal_type, source, created_at) VALUES
      (1, 1, 'now', '2026-12-20', 'lunch', 'text', 'now'),
      (2, 2, 'now', '2026-12-20', 'lunch', 'text', 'now'),
      (3, 3, 'now', '2026-12-20', 'lunch', 'text', 'now'),
      (4, 4, 'now', '2026-12-20', 'lunch', 'text', 'now');

    INSERT INTO meal_items (meal_id, user_id, name, grams, kcal, protein_g, fat_g, carbs_g) VALUES
      (1, 1, 'Омлет', 160, 253, 22.7, 17, 1.5),
      (2, 2, 'Лосось', 150, 310, 30, 19.5, 0),
      (3, 3, 'Йогурт с ягодами', 200, 140, 13, 5, 11),
      (4, 4, 'Овсянка', 250, 225, 8, 4.5, 37.5);

    INSERT INTO medical_markers (user_id, name, value, unit, measured_at, status, confirmed, created_at) VALUES
      (1, 'Глюкоза', '5.2', 'ммоль/л', '2026-12-10', 'normal', 1, 'now'),
      (3, 'Ферритин', '18', 'мкг/л', '2026-12-10', 'low', 1, 'now');

    INSERT INTO water_logs (user_id, date, ml, updated_at) VALUES
      (1, '2026-12-20', 1200, 'now'),
      (3, '2026-12-20', 950, 'now'),
      (4, '2026-12-20', 1600, 'now');

    INSERT INTO cycle_logs (user_id, date, phase, symptoms, notes, created_at) VALUES
      (3, '2026-12-20', 'follicular', '', '', 'now'),
      (4, '2026-12-20', 'luteal', '', '', 'now');
  `);
  return db;
}

describe("4-user strict isolation (Valerii, Anzhela, Соня, Аня)", () => {
  it("isolates meals, medical markers, water, and cycle logs by user_id", () => {
    const db = openDb();
    const expected = new Map([
      [1, "Омлет"],
      [2, "Лосось"],
      [3, "Йогурт с ягодами"],
      [4, "Овсянка"],
    ]);
    for (const [uid, dish] of expected) {
      const rows = db.prepare("SELECT name FROM meal_items WHERE user_id = ?").all(uid) as Array<{ name: string }>;
      expect(rows.map((r) => r.name)).toEqual([dish]);
    }

    // Cross-user read returns nothing
    expect(db.prepare("SELECT * FROM medical_markers WHERE user_id = ?").all(2)).toEqual([]);
    expect(db.prepare("SELECT name FROM medical_markers WHERE user_id = ?").all(3)).toEqual([{ name: "Ферритин" }]);
    expect(db.prepare("SELECT * FROM cycle_logs WHERE user_id = ?").all(1)).toEqual([]);
    expect((db.prepare("SELECT ml FROM water_logs WHERE user_id = ?").get(4) as { ml: number }).ml).toBe(1600);

    // Scoped deletion only removes target user's day
    db.prepare("DELETE FROM meal_items WHERE user_id = ?").run(3);
    db.prepare("DELETE FROM meals WHERE user_id = ?").run(3);
    expect(db.prepare("SELECT * FROM meals WHERE user_id = 3").all()).toEqual([]);
    expect(db.prepare("SELECT * FROM meals WHERE user_id = 1").all().length).toBe(1);
    expect(db.prepare("SELECT * FROM meals WHERE user_id = 4").all().length).toBe(1);
    db.close();
  });
});
