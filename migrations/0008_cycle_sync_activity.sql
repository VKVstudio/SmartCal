-- SmartCal v7: auto cycle phase settings, Bearer sync tokens, and extended daily activity/sleep metrics.

ALTER TABLE settings ADD COLUMN cycle_last_start TEXT;
ALTER TABLE settings ADD COLUMN cycle_length INTEGER NOT NULL DEFAULT 28;

CREATE TABLE IF NOT EXISTS sync_tokens (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

ALTER TABLE daily_metrics ADD COLUMN active_minutes INTEGER;
ALTER TABLE daily_metrics ADD COLUMN resting_hr INTEGER;
ALTER TABLE daily_metrics ADD COLUMN stress_score INTEGER;
ALTER TABLE daily_metrics ADD COLUMN sleep_minutes INTEGER;
ALTER TABLE daily_metrics ADD COLUMN sleep_quality INTEGER;
ALTER TABLE daily_metrics ADD COLUMN source TEXT;
