-- SmartCal v5: Open-Meteo weather cache, location preferences, and daily workout venue overrides.

CREATE TABLE IF NOT EXISTS weather_cache (
  cache_key TEXT PRIMARY KEY,
  json TEXT NOT NULL,
  fetched_at TEXT NOT NULL
);

ALTER TABLE settings ADD COLUMN weather_lat REAL;
ALTER TABLE settings ADD COLUMN weather_lon REAL;
ALTER TABLE settings ADD COLUMN weather_city TEXT;

CREATE TABLE IF NOT EXISTS workout_day_overrides (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  venue_override TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, date)
);
