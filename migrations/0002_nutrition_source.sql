-- Keep existing meal_items readable: new columns have safe defaults, then backfill per-100g from stored portions.

ALTER TABLE meal_items ADD COLUMN fiber_g REAL NOT NULL DEFAULT 0;
ALTER TABLE meal_items ADD COLUMN per100_kcal REAL;
ALTER TABLE meal_items ADD COLUMN per100_protein_g REAL;
ALTER TABLE meal_items ADD COLUMN per100_fat_g REAL;
ALTER TABLE meal_items ADD COLUMN per100_carbs_g REAL;
ALTER TABLE meal_items ADD COLUMN per100_fiber_g REAL NOT NULL DEFAULT 0;
ALTER TABLE meal_items ADD COLUMN nutrition_source TEXT NOT NULL DEFAULT 'estimated';
ALTER TABLE meal_items ADD COLUMN kcal_warning INTEGER NOT NULL DEFAULT 0;

UPDATE meal_items SET
  fiber_g = COALESCE(fiber_g, 0),
  per100_fiber_g = COALESCE(per100_fiber_g, 0),
  nutrition_source = CASE WHEN nutrition_source IN ('label', 'estimated') THEN nutrition_source ELSE 'estimated' END,
  kcal_warning = COALESCE(kcal_warning, 0),
  per100_kcal = CASE WHEN grams > 0 THEN kcal * 100.0 / grams ELSE kcal END,
  per100_protein_g = CASE WHEN grams > 0 THEN protein_g * 100.0 / grams ELSE protein_g END,
  per100_fat_g = CASE WHEN grams > 0 THEN fat_g * 100.0 / grams ELSE fat_g END,
  per100_carbs_g = CASE WHEN grams > 0 THEN carbs_g * 100.0 / grams ELSE carbs_g END;
