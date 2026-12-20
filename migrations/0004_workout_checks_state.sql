-- SmartCal v3: persistent workout checks, health state, training venue, wake time, device preset, UI prefs.
-- Purely additive migration.

CREATE TABLE IF NOT EXISTS workout_checks (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  week_start TEXT NOT NULL,
  day_index INTEGER NOT NULL,
  item_id TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, week_start, day_index, item_id)
);
CREATE INDEX IF NOT EXISTS idx_workout_checks_user_week ON workout_checks(user_id, week_start);

ALTER TABLE settings ADD COLUMN health_state TEXT NOT NULL DEFAULT 'calm';
ALTER TABLE settings ADD COLUMN health_state_since TEXT;
ALTER TABLE settings ADD COLUMN training_venue TEXT NOT NULL DEFAULT 'mixed';
ALTER TABLE settings ADD COLUMN wake_time TEXT;
ALTER TABLE settings ADD COLUMN device_preset TEXT;
ALTER TABLE settings ADD COLUMN week_rules_seen INTEGER NOT NULL DEFAULT 0;
ALTER TABLE settings ADD COLUMN cycle_hide_tips INTEGER NOT NULL DEFAULT 0;
