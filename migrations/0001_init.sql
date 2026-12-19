-- SmartCal D1 schema: 2 users, strict user_id scoping, health + coach + habits.

PRAGMA foreign_keys = ON;

CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  height_cm REAL,
  birth_year INTEGER,
  sex TEXT,
  weight_kg REAL,
  onboarding_complete INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE settings (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  kcal_target REAL NOT NULL,
  protein_g REAL NOT NULL,
  fat_g REAL NOT NULL,
  carbs_g REAL NOT NULL,
  steps_goal_min INTEGER NOT NULL,
  steps_goal_max INTEGER NOT NULL,
  maintenance_kcal REAL NOT NULL,
  holiday_mode INTEGER NOT NULL DEFAULT 0,
  advice_voice INTEGER NOT NULL DEFAULT 0,
  timezone TEXT NOT NULL DEFAULT 'Asia/Yerevan'
);

CREATE TABLE meals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  eaten_at TEXT NOT NULL,
  date TEXT NOT NULL,
  meal_type TEXT NOT NULL,
  source TEXT NOT NULL,
  raw_input TEXT,
  model TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_meals_user_date ON meals(user_id, date);

CREATE TABLE meal_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  meal_id INTEGER NOT NULL REFERENCES meals(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  grams REAL NOT NULL,
  kcal REAL NOT NULL,
  protein_g REAL NOT NULL,
  fat_g REAL NOT NULL,
  carbs_g REAL NOT NULL,
  confidence REAL,
  ai_name TEXT,
  ai_grams REAL,
  ai_kcal REAL,
  ai_protein_g REAL,
  ai_fat_g REAL,
  ai_carbs_g REAL,
  corrected INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_meal_items_meal ON meal_items(meal_id);
CREATE INDEX idx_meal_items_user ON meal_items(user_id);

CREATE TABLE weight_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  measured_at TEXT NOT NULL,
  date TEXT NOT NULL,
  weight_kg REAL NOT NULL
);

CREATE INDEX idx_weight_user_date ON weight_logs(user_id, date);

CREATE TABLE daily_metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  steps INTEGER,
  UNIQUE(user_id, date)
);

CREATE INDEX idx_metrics_user_date ON daily_metrics(user_id, date);

CREATE TABLE user_health_profile (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  fitness_level TEXT NOT NULL DEFAULT 'beginner',
  injuries TEXT NOT NULL DEFAULT '',
  constraints_notes TEXT NOT NULL DEFAULT '',
  equipment TEXT NOT NULL DEFAULT 'walking_only',
  preferred_pace TEXT NOT NULL DEFAULT 'gentle',
  medical_notes TEXT NOT NULL DEFAULT '',
  dietary_notes TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE health_checkins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  energy INTEGER NOT NULL,
  mood INTEGER NOT NULL,
  sleep_hours REAL,
  sleep_quality INTEGER,
  soreness INTEGER,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE(user_id, date)
);

CREATE INDEX idx_checkins_user_date ON health_checkins(user_id, date);

CREATE TABLE workout_plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  week_start TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  plan_json TEXT NOT NULL,
  model TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(user_id, week_start)
);

CREATE TABLE workout_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id INTEGER REFERENCES workout_plans(id) ON DELETE SET NULL,
  date TEXT NOT NULL,
  session_key TEXT NOT NULL,
  title TEXT NOT NULL,
  kind TEXT NOT NULL,
  duration_min INTEGER,
  completed INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  notes TEXT NOT NULL DEFAULT '',
  UNIQUE(user_id, date, session_key)
);

CREATE INDEX idx_workout_logs_user_date ON workout_logs(user_id, date);

CREATE TABLE achievements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  badge_key TEXT NOT NULL,
  earned_at TEXT NOT NULL,
  UNIQUE(user_id, badge_key)
);
