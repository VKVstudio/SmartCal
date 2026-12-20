#!/usr/bin/env node
/**
 * Idempotent helper to add SmartCal users without touching or resetting existing accounts.
 *
 * Input MUST be provided via NEW_USERS_JSON env var:
 *   JSON array of { username, display_name, password, sex: "male" | "female" }
 *
 * Never prints passwords or hashes to stdout/stderr.
 */
import { spawnSync } from "node:child_process";
import { webcrypto } from "node:crypto";
import { unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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

function sqlString(val) {
  return `'${String(val).replace(/'/g, "''")}'`;
}

const rawJson = process.env.NEW_USERS_JSON?.trim();
if (!rawJson) {
  console.error("Set NEW_USERS_JSON env var before running add-users.mjs");
  process.exit(1);
}

let users;
try {
  users = JSON.parse(rawJson);
} catch {
  console.error("NEW_USERS_JSON must be valid JSON");
  process.exit(1);
}

if (!Array.isArray(users) || !users.length) {
  console.error("NEW_USERS_JSON must be a non-empty array");
  process.exit(1);
}

for (const u of users) {
  if (!u || typeof u.username !== "string" || !/^[a-z0-9_]{2,24}$/.test(u.username)) {
    console.error("Invalid username format in NEW_USERS_JSON");
    process.exit(1);
  }
  if (typeof u.display_name !== "string" || !u.display_name.trim()) {
    console.error("Invalid display_name in NEW_USERS_JSON");
    process.exit(1);
  }
  if (typeof u.password !== "string" || u.password.trim().length < 6) {
    console.error("Invalid password length in NEW_USERS_JSON");
    process.exit(1);
  }
  if (u.sex !== "male" && u.sex !== "female") {
    console.error("sex must be 'male' or 'female' in NEW_USERS_JSON");
    process.exit(1);
  }
}

const isRemote = process.argv.includes("--remote");
const dryRun = process.argv.includes("--dry-run");
const now = new Date().toISOString();

const statements = [];
for (const u of users) {
  const hash = await hashPassword(u.password.trim());
  const isMale = u.sex === "male";
  const kcal = isMale ? 2100 : 1650;
  const protein = isMale ? 150 : 105;
  const fat = isMale ? 70 : 55;
  const carbs = isMale ? 210 : 180;
  const stepsMin = isMale ? 8000 : 7000;
  const stepsMax = isMale ? 15000 : 12000;
  const maint = isMale ? 2500 : 2000;
  const water = isMale ? 2200 : 1800;
  const cycle = isMale ? 0 : 1;

  statements.push(`
INSERT OR IGNORE INTO users (username, display_name, pin_hash, height_cm, birth_year, sex, weight_kg, onboarding_complete, created_at)
VALUES (${sqlString(u.username)}, ${sqlString(u.display_name.trim())}, ${sqlString(hash)}, NULL, NULL, ${sqlString(u.sex)}, NULL, 0, ${sqlString(now)});

INSERT OR IGNORE INTO settings (
  user_id, kcal_target, protein_g, fat_g, carbs_g,
  steps_goal_min, steps_goal_max, maintenance_kcal,
  holiday_mode, advice_voice, timezone,
  module_workouts, module_coach, coach_manual_only, module_missions, module_medical, module_water, module_cycle, water_goal_ml, activity_level, goal_mode, theme
)
SELECT id, ${kcal}, ${protein}, ${fat}, ${carbs}, ${stepsMin}, ${stepsMax}, ${maint}, 0, 0, 'Asia/Yerevan', 1, 1, 1, 1, 0, 1, ${cycle}, ${water}, 'light', 'maintain', 'light'
FROM users WHERE username = ${sqlString(u.username)};

INSERT OR IGNORE INTO user_health_profile (
  user_id, fitness_level, injuries, constraints_notes, equipment, preferred_pace,
  medical_notes, dietary_notes, allergies, disliked_foods, favorite_foods, preferred_cuisines, medical_conditions, delete_lab_source, updated_at
)
SELECT id, 'beginner', '', '', 'home_bodyweight', 'gentle', '', '', '', '', '', '', '', 1, ${sqlString(now)}
FROM users WHERE username = ${sqlString(u.username)};
`);
}

if (dryRun) {
  console.log(`Dry run OK: SQL prepared for ${users.map((u) => u.username).join(", ")} (hashes omitted).`);
  process.exit(0);
}

const tmpSql = join(tmpdir(), `smartcal-users-${Date.now()}.sql`);
writeFileSync(tmpSql, statements.join("\n"), "utf8");
try {
  const args = ["wrangler", "d1", "execute", "smartcal-db", isRemote ? "--remote" : "--local", "--file", tmpSql];
  const result = spawnSync("npx", args, { stdio: "inherit", shell: process.platform === "win32" });
  if (result.status !== 0) process.exit(result.status ?? 1);
  console.log(`${isRemote ? "Remote" : "Local"} users ensured: ${users.map((u) => u.username).join(", ")} (existing accounts untouched).`);
} finally {
  try { unlinkSync(tmpSql); } catch {}
}
