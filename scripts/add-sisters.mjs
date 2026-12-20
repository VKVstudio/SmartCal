#!/usr/bin/env node
/**
 * Idempotent helper to add sisters accounts (Соня / sonya and Аня / anya)
 * without touching or resetting existing Valerii / Anzhela accounts.
 *
 * Passwords MUST be provided via SONYA_PASSWORD and ANYA_PASSWORD env vars.
 * Never prints passwords or hashes to logs.
 */
import { spawnSync } from "node:child_process";
import { webcrypto } from "node:crypto";

const crypto = webcrypto;
const encoder = new TextEncoder();

function toBase64Url(bytes) {
  return Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function hashPassword(password, iterations = 100_000) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations, hash: "SHA-256" }, key, 256);
  return `pbkdf2$${iterations}$${toBase64Url(salt)}$${toBase64Url(bits)}`;
}

const sonyaPassword = process.env.SONYA_PASSWORD?.trim();
const anyaPassword = process.env.ANYA_PASSWORD?.trim();
if (!sonyaPassword || !anyaPassword) {
  console.error("Set SONYA_PASSWORD and ANYA_PASSWORD env vars before running add-sisters.mjs");
  process.exit(1);
}

const isRemote = process.argv.includes("--remote");
const dryRun = process.argv.includes("--dry-run");
const now = new Date().toISOString();

const sonyaHash = await hashPassword(sonyaPassword);
const anyaHash = await hashPassword(anyaPassword);

const sql = `
INSERT OR IGNORE INTO users (username, display_name, pin_hash, height_cm, birth_year, sex, weight_kg, onboarding_complete, created_at)
VALUES
  ('sonya', 'Соня', '${sonyaHash}', NULL, NULL, 'female', NULL, 0, '${now}'),
  ('anya', 'Аня', '${anyaHash}', NULL, NULL, 'female', NULL, 0, '${now}');

INSERT OR IGNORE INTO settings (
  user_id, kcal_target, protein_g, fat_g, carbs_g,
  steps_goal_min, steps_goal_max, maintenance_kcal,
  holiday_mode, advice_voice, timezone,
  module_workouts, module_coach, coach_manual_only, module_missions, module_medical, module_water, module_cycle, water_goal_ml, activity_level, goal_mode, theme
)
SELECT id, 1650, 105, 55, 180, 7000, 12000, 2000, 0, 0, 'Asia/Yerevan', 1, 1, 1, 1, 0, 1, 1, 1800, 'light', 'maintain', 'light'
FROM users WHERE username IN ('sonya', 'anya');

INSERT OR IGNORE INTO user_health_profile (
  user_id, fitness_level, injuries, constraints_notes, equipment, preferred_pace,
  medical_notes, dietary_notes, allergies, disliked_foods, favorite_foods, preferred_cuisines, medical_conditions, delete_lab_source, updated_at
)
SELECT id, 'beginner', '', '', 'home_bodyweight', 'gentle', '', '', '', '', '', '', '', 1, '${now}'
FROM users WHERE username IN ('sonya', 'anya');
`;

if (dryRun) {
  console.log("Dry run OK: SQL prepared for sonya and anya (hashes omitted).");
  process.exit(0);
}

import { writeFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmpSql = join(tmpdir(), `smartcal-sisters-${Date.now()}.sql`);
writeFileSync(tmpSql, sql, "utf8");
try {
  const args = ["wrangler", "d1", "execute", "smartcal-db", isRemote ? "--remote" : "--local", "--file", tmpSql];
  const result = spawnSync("npx", args, { stdio: "inherit", shell: process.platform === "win32" });
  if (result.status !== 0) process.exit(result.status ?? 1);
  console.log(isRemote ? "Remote sisters accounts ensured (existing users untouched)." : "Local sisters accounts ensured (existing users untouched).");
} finally {
  try { unlinkSync(tmpSql); } catch {}
}
