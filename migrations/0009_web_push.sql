-- SmartCal v8: optional quiet Web Push subscriptions, settings, and delivery log.
-- Disabled by default for every user.

ALTER TABLE settings ADD COLUMN push_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE settings ADD COLUMN quiet_from TEXT NOT NULL DEFAULT '22:00';
ALTER TABLE settings ADD COLUMN quiet_to TEXT NOT NULL DEFAULT '09:00';

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_push_subs_user ON push_subscriptions(user_id);

CREATE TABLE IF NOT EXISTS push_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  kind TEXT NOT NULL,
  sent_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_push_log_user_date ON push_log(user_id, date);
