-- SmartCal v9: customizable waking day cutoff hour (sleep-to-sleep schedule).
-- Default 0 keeps standard midnight boundary for all users.

ALTER TABLE settings ADD COLUMN day_cutoff_hour INTEGER NOT NULL DEFAULT 0;
