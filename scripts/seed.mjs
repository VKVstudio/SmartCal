#!/usr/bin/env node
/**
 * Local D1 seed for 4 SmartCal users: valerii, anzhela, sonya, anya.
 * Uses INSERT OR IGNORE so existing accounts and passwords are never overwritten.
 */
import { spawnSync } from "node:child_process";
import { webcrypto } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const crypto = webcrypto;
const encoder = new TextEncoder();

function toBase64Url(bytes) {
  return Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function hashPin(pin, iterations = 100_000) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", encoder.encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations, hash: "SHA-256" }, key, 256);
  return `pbkdf2$${iterations}$${toBase64Url(salt)}$${toBase64Url(bits)}`;
}

function loadDevVars() {
  const path = resolve(".dev.vars");
  if (!existsSync(path)) return {};
  const out = {};
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const idx = trimmed.indexOf("=");
    out[trimmed.slice(0, idx)] = trimmed.slice(idx + 1).trim();
  }
  return out;
}

const isRemote = process.argv.includes("--remote");
if (isRemote) {
  console.error("Refusing to run demo seed against --remote. Use scripts/add-sisters.mjs for adding sisters safely.");
  process.exit(1);
}

const vars = { ...loadDevVars(), ...process.env };
const pin1 = vars.SEED_USER1_PIN || "1950";
const pin2 = vars.SEED_USER2_PIN || "2026";
const pin3 = vars.SEED_SONYA_PIN || "3031";
const pin4 = vars.SEED_ANYA_PIN || "4042";
const now = new Date().toISOString();

const [hash1, hash2, hash3, hash4] = await Promise.all([
  hashPin(pin1),
  hashPin(pin2),
  hashPin(pin3),
  hashPin(pin4),
]);

const sql = `
INSERT OR IGNORE INTO users (id, username, display_name, pin_hash, height_cm, birth_year, sex, weight_kg, onboarding_complete, created_at)
VALUES
  (1, 'valerii', 'Валерий', '${hash1}', 178, 1985, 'male', 105, 1, '${now}'),
  (2, 'anzhela', 'Анжела', '${hash2}', 168, 1990, 'female', 62, 1, '${now}'),
  (3, 'sonya', 'Соня', '${hash3}', 166, 1996, 'female', 58, 1, '${now}'),
  (4, 'anya', 'Аня', '${hash4}', 165, 1998, 'female', 56, 1, '${now}');

INSERT OR IGNORE INTO settings (
  user_id, kcal_target, protein_g, fat_g, carbs_g,
  steps_goal_min, steps_goal_max, maintenance_kcal,
  holiday_mode, advice_voice, timezone,
  module_workouts, module_coach, coach_manual_only, module_missions, module_medical, module_water, module_cycle, water_goal_ml, activity_level, goal_mode, theme
)
VALUES
  (1, 1950, 150, 65, 190, 10000, 20000, 2400, 0, 0, 'Asia/Yerevan', 1, 1, 1, 1, 0, 1, 0, 2400, 'sedentary', 'lose', 'light'),
  (2, 1650, 105, 55, 180, 7000, 12000, 2000, 0, 0, 'Asia/Yerevan', 1, 1, 1, 1, 0, 1, 1, 1800, 'light', 'maintain', 'light'),
  (3, 1650, 105, 55, 180, 7000, 12000, 2000, 0, 0, 'Asia/Yerevan', 1, 1, 1, 1, 0, 1, 1, 1800, 'light', 'maintain', 'light'),
  (4, 1650, 100, 55, 185, 7000, 12000, 2000, 0, 0, 'Asia/Yerevan', 1, 1, 1, 1, 0, 1, 1, 1800, 'light', 'maintain', 'light');

INSERT OR IGNORE INTO user_health_profile (
  user_id, fitness_level, injuries, constraints_notes, equipment, preferred_pace,
  medical_notes, dietary_notes, allergies, disliked_foods, favorite_foods, preferred_cuisines, medical_conditions, delete_lab_source, updated_at
)
VALUES
  (1, 'beginner', '', 'Работа сидячая. Цель — спокойно снижать вес.', 'walking_only', 'gentle', '', '', '', '', 'Творог, яйца, куриная грудка, гречка', 'Русская, армянская, грузинская', '', 1, '${now}'),
  (2, 'beginner', '', '', 'home_bodyweight', 'gentle', '', '', '', '', 'Греческий йогурт, авокадо, ягоды, лосось', 'Средиземноморская, домашняя', '', 1, '${now}'),
  (3, 'beginner', '', '', 'home_bodyweight', 'gentle', '', '', '', '', '', '', '', 1, '${now}'),
  (4, 'beginner', '', '', 'walking_only', 'gentle', '', '', '', '', '', '', '', 1, '${now}');
`;

import { writeFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmpSql = join(tmpdir(), `smartcal-seed-${Date.now()}.sql`);
writeFileSync(tmpSql, sql, "utf8");
try {
  const args = ["wrangler", "d1", "execute", "smartcal-db", "--local", "--file", tmpSql];
  const result = spawnSync("npx", args, { stdio: "inherit", shell: process.platform === "win32" });
  if (result.status !== 0) process.exit(result.status ?? 1);
  console.log("Local seed applied for valerii, anzhela, sonya, anya.");
} finally {
  try { unlinkSync(tmpSql); } catch {}
}
