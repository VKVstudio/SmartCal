#!/usr/bin/env node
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
    out[trimmed.slice(0, idx)] = trimmed.slice(idx + 1);
  }
  return out;
}

const local = process.argv.includes("--local") || !process.argv.includes("--remote");
const vars = { ...loadDevVars(), ...process.env };
const pin1 = vars.SEED_USER1_PIN || "1950";
const pin2 = vars.SEED_USER2_PIN || "2026";
const now = new Date().toISOString();

const hash1 = await hashPin(pin1);
const hash2 = await hashPin(pin2);

const sql = `
INSERT OR IGNORE INTO users (id, username, display_name, pin_hash, height_cm, birth_year, sex, weight_kg, onboarding_complete, created_at)
VALUES
  (1, 'valerii', 'Валерий', '${hash1}', 178, 1985, 'male', 105, 1, '${now}'),
  (2, 'user2', 'Второй пользователь', '${hash2}', NULL, NULL, NULL, NULL, 0, '${now}');

INSERT OR IGNORE INTO settings (user_id, kcal_target, protein_g, fat_g, carbs_g, steps_goal_min, steps_goal_max, maintenance_kcal, holiday_mode, advice_voice, timezone)
VALUES
  (1, 1950, 150, 65, 190, 10000, 20000, 2400, 0, 0, 'Asia/Yerevan'),
  (2, 1800, 120, 60, 180, 8000, 12000, 2200, 0, 0, 'Asia/Yerevan');

INSERT OR IGNORE INTO user_health_profile (user_id, fitness_level, injuries, constraints_notes, equipment, preferred_pace, medical_notes, dietary_notes, updated_at)
VALUES
  (1, 'beginner', '', 'Работа сидячая. Цель — спокойно снижать вес.', 'walking_only', 'gentle', '', 'Русская, армянская и грузинская кухня.', '${now}'),
  (2, 'beginner', '', '', 'home', 'gentle', '', '', '${now}');
`;

const args = ["wrangler", "d1", "execute", "smartcal-db", local ? "--local" : "--remote", "--command", sql];
const result = spawnSync("npx", args, { stdio: "inherit" });
if (result.status !== 0) process.exit(result.status ?? 1);
console.log(local ? "Local seed applied for valerii and user2." : "Remote seed applied.");
