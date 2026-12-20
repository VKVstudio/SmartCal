-- SmartCal v2: modular features, medical markers, coach cache, favorites, water, cycle, rate limits.
-- Purely additive migration: preserves all existing users (valerii, anzhela) and their passwords/data.

ALTER TABLE settings ADD COLUMN module_workouts INTEGER NOT NULL DEFAULT 1;
ALTER TABLE settings ADD COLUMN module_coach INTEGER NOT NULL DEFAULT 1;
ALTER TABLE settings ADD COLUMN coach_manual_only INTEGER NOT NULL DEFAULT 1;
ALTER TABLE settings ADD COLUMN module_missions INTEGER NOT NULL DEFAULT 1;
ALTER TABLE settings ADD COLUMN module_medical INTEGER NOT NULL DEFAULT 0;
ALTER TABLE settings ADD COLUMN module_water INTEGER NOT NULL DEFAULT 1;
ALTER TABLE settings ADD COLUMN module_cycle INTEGER NOT NULL DEFAULT 0;
ALTER TABLE settings ADD COLUMN water_goal_ml INTEGER NOT NULL DEFAULT 2000;
ALTER TABLE settings ADD COLUMN activity_level TEXT NOT NULL DEFAULT 'sedentary';
ALTER TABLE settings ADD COLUMN goal_mode TEXT NOT NULL DEFAULT 'lose';
ALTER TABLE settings ADD COLUMN theme TEXT NOT NULL DEFAULT 'light';

ALTER TABLE user_health_profile ADD COLUMN allergies TEXT NOT NULL DEFAULT '';
ALTER TABLE user_health_profile ADD COLUMN disliked_foods TEXT NOT NULL DEFAULT '';
ALTER TABLE user_health_profile ADD COLUMN favorite_foods TEXT NOT NULL DEFAULT '';
ALTER TABLE user_health_profile ADD COLUMN preferred_cuisines TEXT NOT NULL DEFAULT '';
ALTER TABLE user_health_profile ADD COLUMN medical_conditions TEXT NOT NULL DEFAULT '';
ALTER TABLE user_health_profile ADD COLUMN delete_lab_source INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS medical_markers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  value TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT '',
  measured_at TEXT NOT NULL,
  reference_range TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'normal',
  confirmed INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_medical_markers_user ON medical_markers(user_id, measured_at DESC);

CREATE TABLE IF NOT EXISTS coach_cache (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  state_hash TEXT NOT NULL,
  advice_text TEXT NOT NULL,
  model TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, date)
);

CREATE TABLE IF NOT EXISTS favorite_meals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  meal_type TEXT NOT NULL DEFAULT 'snack',
  items_json TEXT NOT NULL,
  uses_count INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_favorite_meals_user ON favorite_meals(user_id, uses_count DESC);

CREATE TABLE IF NOT EXISTS water_logs (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  ml INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, date)
);

CREATE TABLE IF NOT EXISTS cycle_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  phase TEXT NOT NULL DEFAULT 'unknown',
  symptoms TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE(user_id, date)
);
CREATE INDEX IF NOT EXISTS idx_cycle_logs_user_date ON cycle_logs(user_id, date DESC);

CREATE TABLE IF NOT EXISTS rate_limits (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bucket TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL,
  PRIMARY KEY (user_id, bucket)
);
