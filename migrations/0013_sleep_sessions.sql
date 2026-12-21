CREATE TABLE IF NOT EXISTS sleep_webhook_state (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  started_at TEXT,
  paused_at TEXT,
  paused_ms INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
