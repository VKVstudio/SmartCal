-- SmartCal v6: manual meal type flag for rhythm-based chronology.

ALTER TABLE meals ADD COLUMN meal_type_manual INTEGER NOT NULL DEFAULT 0;
