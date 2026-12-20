-- SmartCal v10: minute precision for waking day cutoff (e.g. 04:30).

ALTER TABLE settings ADD COLUMN day_cutoff_min INTEGER NOT NULL DEFAULT 0;
