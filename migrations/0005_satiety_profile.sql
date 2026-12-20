-- SmartCal v4: satiety_profile qualitative tag on meal_items.
-- fiber_g already exists from 0002_nutrition_source.sql.

ALTER TABLE meal_items ADD COLUMN satiety_profile TEXT;
