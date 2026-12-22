import { buildTodayAdaptation } from "../../shared/coach";
import { computeHabits, newlyEarnedBadges, proteinHit, type HabitDayInput } from "../../shared/habits";
import {
  addDaysIso,
  applyPortionMath,
  derivePer100g,
  eachDate,
  logicalTodayInTimeZone,
  remainingTotals,
  roundTotals,
  sumItems,
} from "../../shared/nutrition";
import { sanitizeDishName } from "../../shared/sanitize";
import type {
  ActivityLevel,
  CycleLogRecord,
  CyclePhase,
  DevicePreset,
  FavoriteMeal,
  GoalMode,
  HealthCheckin,
  HealthProfile,
  HistoryDay,
  MarkerStatus,
  MealItemRecord,
  MealRecord,
  MealSource,
  MealType,
  MedicalMarker,
  NutritionSource,
  Per100g,
  RecognitionItem,
  SummaryResponse,
  ThemeMode,
  TrainingFocus,
  TrainingVenue,
  UserSettings,
  WorkoutCheckRecord,
  WorkoutLogRecord,
  WorkoutPlanPayload,
  WorkoutPlanRecord,
} from "../../shared/types";
import { HttpError } from "./http";

function asBool(value: unknown, fallback = false): boolean {
  if (value == null) return fallback;
  return Boolean(Number(value));
}

export async function getSettings(db: D1Database, userId: number): Promise<UserSettings> {
  const row = await db.prepare("SELECT * FROM settings WHERE user_id = ?").bind(userId).first<Record<string, unknown>>();
  if (!row) throw new HttpError("Настройки не найдены", 404);
  return {
    kcal_target: Number(row.kcal_target),
    protein_g: Number(row.protein_g),
    fat_g: Number(row.fat_g),
    carbs_g: Number(row.carbs_g),
    steps_goal_min: Number(row.steps_goal_min),
    steps_goal_max: Number(row.steps_goal_max),
    maintenance_kcal: Number(row.maintenance_kcal),
    holiday_mode: asBool(row.holiday_mode, false),
    advice_voice: asBool(row.advice_voice, false),
    timezone: String(row.timezone || "Asia/Yerevan"),
    module_workouts: asBool(row.module_workouts, true),
    module_coach: asBool(row.module_coach, true),
    coach_manual_only: asBool(row.coach_manual_only, true),
    module_missions: asBool(row.module_missions, true),
    module_medical: asBool(row.module_medical, false),
    module_water: asBool(row.module_water, true),
    module_cycle: asBool(row.module_cycle, false),
    water_goal_ml: Number(row.water_goal_ml ?? 2000) || 2000,
    activity_level: (row.activity_level as ActivityLevel) || "sedentary",
    goal_mode: (row.goal_mode as GoalMode) || "lose",
    theme: (row.theme as ThemeMode) || "light",
    health_state: row.health_state === "flare" ? "flare" : "calm",
    health_state_since: (row.health_state_since as string) ?? null,
    training_venue: (["outdoor", "home", "gym", "mixed"].includes(String(row.training_venue))
      ? String(row.training_venue)
      : "mixed") as TrainingVenue,
    wake_time: (row.wake_time as string) ?? null,
    device_preset: row.device_preset === "ticwatch_mobvoi" ? ("ticwatch_mobvoi" as DevicePreset) : null,
    week_rules_seen: asBool(row.week_rules_seen, false),
    cycle_hide_tips: asBool(row.cycle_hide_tips, false),
    cycle_last_start: (row.cycle_last_start as string) ?? null,
    cycle_length: Number(row.cycle_length ?? 28) || 28,
    weather_city: (row.weather_city as string) ?? null,
    push_enabled: asBool(row.push_enabled, false),
    quiet_from: String(row.quiet_from || "22:00"),
    quiet_to: String(row.quiet_to || "09:00"),
    day_cutoff_hour: Math.min(8, Math.max(0, Math.round(Number(row.day_cutoff_hour ?? 0) || 0))),
    day_cutoff_min: Math.min(59, Math.max(0, Math.round(Number(row.day_cutoff_min ?? 0) || 0))),
    target_weight_kg: row.target_weight_kg != null ? Number(row.target_weight_kg) : null,
    target_months: row.target_months != null ? Number(row.target_months) : null,
    goal_note: row.goal_note ? String(row.goal_note) : null,
  };
}

export function activeKcalTarget(settings: UserSettings): number {
  return settings.holiday_mode ? settings.maintenance_kcal : settings.kcal_target;
}

export async function listMeals(db: D1Database, userId: number, date: string): Promise<MealRecord[]> {
  const meals = await db
    .prepare("SELECT * FROM meals WHERE user_id = ? AND date = ? ORDER BY eaten_at ASC, id ASC")
    .bind(userId, date)
    .all<Record<string, unknown>>();
  const items = await db
    .prepare(
      `SELECT meal_items.* FROM meal_items
       JOIN meals ON meals.id = meal_items.meal_id
       WHERE meals.user_id = ? AND meals.date = ? AND meal_items.user_id = ?
       ORDER BY meal_items.id ASC`,
    )
    .bind(userId, date, userId)
    .all<Record<string, unknown>>();
  const byMeal = new Map<number, MealItemRecord[]>();
  for (const row of items.results ?? []) {
    const mealId = Number(row.meal_id);
    const list = byMeal.get(mealId) ?? [];
    list.push(mapItem(row));
    byMeal.set(mealId, list);
  }
  return (meals.results ?? []).map((row) => mapMeal(row, byMeal.get(Number(row.id)) ?? []));
}

function mapMeal(row: Record<string, unknown>, items: MealItemRecord[]): MealRecord {
  return {
    id: Number(row.id),
    eaten_at: String(row.eaten_at),
    date: String(row.date),
    meal_type: row.meal_type as MealType,
    source: row.source as MealSource,
    raw_input: (row.raw_input as string) ?? null,
    model: (row.model as string) ?? null,
    created_at: String(row.created_at),
    items,
  };
}

function asNutritionSource(value: unknown): NutritionSource {
  if (value === "label") return "label";
  if (value === "catalog") return "catalog";
  return "estimated";
}

function per100FromRow(row: Record<string, unknown>): Per100g {
  const grams = Number(row.grams) || 0;
  const fallback = derivePer100g({
    grams,
    kcal: Number(row.kcal) || 0,
    protein_g: Number(row.protein_g) || 0,
    fat_g: Number(row.fat_g) || 0,
    carbs_g: Number(row.carbs_g) || 0,
    fiber_g: Number(row.fiber_g) || 0,
  });
  return {
    kcal: row.per100_kcal == null ? fallback.kcal : Number(row.per100_kcal),
    protein_g: row.per100_protein_g == null ? fallback.protein_g : Number(row.per100_protein_g),
    fat_g: row.per100_fat_g == null ? fallback.fat_g : Number(row.per100_fat_g),
    carbs_g: row.per100_carbs_g == null ? fallback.carbs_g : Number(row.per100_carbs_g),
    fiber_g: row.per100_fiber_g == null ? fallback.fiber_g : Number(row.per100_fiber_g),
  };
}

function mapItem(row: Record<string, unknown>): MealItemRecord {
  return {
    id: Number(row.id),
    meal_id: Number(row.meal_id),
    name: sanitizeDishName(String(row.name)),
    grams: Number(row.grams),
    kcal: Number(row.kcal),
    protein_g: Number(row.protein_g),
    fat_g: Number(row.fat_g),
    carbs_g: Number(row.carbs_g),
    fiber_g: Number(row.fiber_g) || 0,
    per_100g: per100FromRow(row),
    source: asNutritionSource(row.nutrition_source),
    kcal_warning: Boolean(row.kcal_warning),
    confidence: row.confidence == null ? null : Number(row.confidence),
    ai_name: (row.ai_name as string) ?? null,
    ai_grams: row.ai_grams == null ? null : Number(row.ai_grams),
    ai_kcal: row.ai_kcal == null ? null : Number(row.ai_kcal),
    ai_protein_g: row.ai_protein_g == null ? null : Number(row.ai_protein_g),
    ai_fat_g: row.ai_fat_g == null ? null : Number(row.ai_fat_g),
    ai_carbs_g: row.ai_carbs_g == null ? null : Number(row.ai_carbs_g),
    satiety_profile: (row.satiety_profile as MealItemRecord["satiety_profile"]) ?? null,
    corrected: Boolean(row.corrected),
  };
}

export function prepareMealItem(item: RecognitionItem & Partial<MealItemRecord>): RecognitionItem & Partial<MealItemRecord> {
  const source: NutritionSource = item.source === "label" ? "label" : item.source === "catalog" ? "catalog" : "estimated";
  const prepared = applyPortionMath(
    {
      grams: Number(item.grams) || 0,
      kcal: Number(item.kcal) || 0,
      protein_g: Number(item.protein_g) || 0,
      fat_g: Number(item.fat_g) || 0,
      carbs_g: Number(item.carbs_g) || 0,
      fiber_g: Number(item.fiber_g) || 0,
      per_100g: item.per_100g,
      source,
    },
    Number(item.grams) || 0,
  );
  return {
    ...item,
    name: sanitizeDishName(item.name || "Блюдо") || "Блюдо",
    grams: prepared.grams,
    kcal: prepared.kcal,
    protein_g: prepared.protein_g,
    fat_g: prepared.fat_g,
    carbs_g: prepared.carbs_g,
    fiber_g: prepared.fiber_g ?? 0,
    per_100g: prepared.per_100g ?? derivePer100g(prepared),
    source: prepared.source,
    kcal_warning: Boolean(prepared.kcal_warning),
  };
}

export async function getSummary(db: D1Database, userId: number, date: string, fallbackTz = "Asia/Yerevan"): Promise<SummaryResponse> {
  const settings = await getSettings(db, userId);
  const today = logicalTodayInTimeZone(
    settings.timezone || fallbackTz,
    settings.day_cutoff_hour || 0,
    new Date(),
    settings.day_cutoff_min || 0,
  );
  const meals = await listMeals(db, userId, date);
  const eaten = roundTotals(sumItems(meals.flatMap((meal) => meal.items)));
  const kcalTarget = activeKcalTarget(settings);
  const metrics = await db
    .prepare("SELECT steps FROM daily_metrics WHERE user_id = ? AND date = ?")
    .bind(userId, date)
    .first<{ steps: number | null }>();
  const weight = await db
    .prepare("SELECT weight_kg FROM weight_logs WHERE user_id = ? AND date = ? ORDER BY id DESC LIMIT 1")
    .bind(userId, date)
    .first<{ weight_kg: number }>();
  const water = await getWater(db, userId, date);
  const recentDatesRows = await db
    .prepare("SELECT DISTINCT date FROM meals WHERE user_id = ? AND date >= ? AND date <= ? ORDER BY date ASC")
    .bind(userId, addDaysIso(date, -21), addDaysIso(today, 1))
    .all<{ date: string }>();
  const coachCached = await getCoachCache(db, userId, date);
  const cycle = settings.module_cycle ? await getCycleLog(db, userId, date) : null;

  return {
    date,
    today,
    is_today: date === today,
    holiday_mode: settings.holiday_mode,
    targets: {
      kcal: kcalTarget,
      protein_g: settings.protein_g,
      fat_g: settings.fat_g,
      carbs_g: settings.carbs_g,
      steps_goal_min: settings.steps_goal_min,
      steps_goal_max: settings.steps_goal_max,
      water_goal_ml: settings.water_goal_ml,
    },
    eaten,
    remaining: remainingTotals(
      { kcal: kcalTarget, protein_g: settings.protein_g, fat_g: settings.fat_g, carbs_g: settings.carbs_g },
      eaten,
    ),
    steps: metrics?.steps ?? null,
    weight_kg: weight?.weight_kg ?? null,
    water_ml: water,
    meals,
    advice: coachCached?.advice_text ?? null,
    days_with_meals: (recentDatesRows.results ?? []).map((r) => String(r.date)),
    cycle,
  };
}

export async function insertMeal(
  db: D1Database,
  userId: number,
  input: {
    date: string;
    meal_type: MealType;
    source: MealSource;
    raw_input?: string | null;
    model?: string | null;
    items: Array<RecognitionItem & Partial<MealItemRecord>>;
  },
): Promise<MealRecord> {
  if (!input.items.length) throw new HttpError("Добавьте хотя бы одно блюдо", 400);
  const now = new Date().toISOString();
  const meal = await db
    .prepare(
      `INSERT INTO meals (user_id, eaten_at, date, meal_type, source, raw_input, model, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(userId, now, input.date, input.meal_type, input.source, input.raw_input ?? null, input.model ?? null, now)
    .run();
  const mealId = Number(meal.meta.last_row_id);
  for (const raw of input.items) {
    const item = prepareMealItem(raw);
    const per = item.per_100g ?? derivePer100g(item);
    const corrected =
      item.corrected ||
      (item.ai_name && item.ai_name !== item.name) ||
      (item.ai_grams != null && Number(item.ai_grams) !== Number(item.grams))
        ? 1
        : 0;
    const dbSource = item.source === "label" ? "label" : "estimated";
    await db
      .prepare(
        `INSERT INTO meal_items (
          meal_id, user_id, name, grams, kcal, protein_g, fat_g, carbs_g, fiber_g,
          per100_kcal, per100_protein_g, per100_fat_g, per100_carbs_g, per100_fiber_g,
          nutrition_source, kcal_warning, confidence,
          ai_name, ai_grams, ai_kcal, ai_protein_g, ai_fat_g, ai_carbs_g, satiety_profile, corrected
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        mealId,
        userId,
        item.name,
        item.grams,
        item.kcal,
        item.protein_g,
        item.fat_g,
        item.carbs_g,
        item.fiber_g ?? 0,
        per.kcal,
        per.protein_g,
        per.fat_g,
        per.carbs_g,
        per.fiber_g,
        dbSource,
        item.kcal_warning ? 1 : 0,
        item.confidence ?? null,
        item.ai_name ?? item.name,
        item.ai_grams ?? item.grams,
        item.ai_kcal ?? item.kcal,
        item.ai_protein_g ?? item.protein_g,
        item.ai_fat_g ?? item.fat_g,
        item.ai_carbs_g ?? item.carbs_g,
        item.satiety_profile ?? null,
        corrected,
      )
      .run();
  }
  const meals = await listMeals(db, userId, input.date);
  const saved = meals.find((row) => row.id === mealId);
  if (!saved) throw new HttpError("Не удалось сохранить приём пищи", 500);
  return saved;
}

export async function deleteMeal(db: D1Database, userId: number, mealId: number): Promise<void> {
  const meal = await db.prepare("SELECT id FROM meals WHERE id = ? AND user_id = ?").bind(mealId, userId).first();
  if (!meal) throw new HttpError("Запись не найдена", 404);
  await db.prepare("DELETE FROM meal_items WHERE meal_id = ? AND user_id = ?").bind(mealId, userId).run();
  await db.prepare("DELETE FROM meals WHERE id = ? AND user_id = ?").bind(mealId, userId).run();
}

export async function updateMealItem(
  db: D1Database,
  userId: number,
  itemId: number,
  patch: Partial<Pick<MealItemRecord, "name" | "grams" | "kcal" | "protein_g" | "fat_g" | "carbs_g" | "fiber_g">>,
): Promise<MealItemRecord> {
  const row = await db
    .prepare("SELECT * FROM meal_items WHERE id = ? AND user_id = ?")
    .bind(itemId, userId)
    .first<Record<string, unknown>>();
  if (!row) throw new HttpError("Блюдо не найдено", 404);
  const current = mapItem(row);
  const nextGrams = patch.grams ?? current.grams;
  const scaled =
    patch.grams != null && patch.kcal == null
      ? applyPortionMath(current, nextGrams)
      : applyPortionMath(
          {
            ...current,
            grams: nextGrams,
            kcal: patch.kcal ?? current.kcal,
            protein_g: patch.protein_g ?? current.protein_g,
            fat_g: patch.fat_g ?? current.fat_g,
            carbs_g: patch.carbs_g ?? current.carbs_g,
            fiber_g: patch.fiber_g ?? current.fiber_g,
          },
          nextGrams,
        );
  const next = {
    name: sanitizeDishName(patch.name ?? current.name) || current.name,
    grams: scaled.grams,
    kcal: scaled.kcal,
    protein_g: scaled.protein_g,
    fat_g: scaled.fat_g,
    carbs_g: scaled.carbs_g,
    fiber_g: scaled.fiber_g ?? 0,
    per_100g: scaled.per_100g ?? current.per_100g,
    source: current.source === "label" ? "label" : "estimated",
    kcal_warning: Boolean(scaled.kcal_warning),
  };
  await db
    .prepare(
      `UPDATE meal_items SET name = ?, grams = ?, kcal = ?, protein_g = ?, fat_g = ?, carbs_g = ?, fiber_g = ?,
        per100_kcal = ?, per100_protein_g = ?, per100_fat_g = ?, per100_carbs_g = ?, per100_fiber_g = ?,
        nutrition_source = ?, kcal_warning = ?, corrected = 1
       WHERE id = ? AND user_id = ?`,
    )
    .bind(
      next.name,
      next.grams,
      next.kcal,
      next.protein_g,
      next.fat_g,
      next.carbs_g,
      next.fiber_g,
      next.per_100g.kcal,
      next.per_100g.protein_g,
      next.per_100g.fat_g,
      next.per_100g.carbs_g,
      next.per_100g.fiber_g,
      next.source,
      next.kcal_warning ? 1 : 0,
      itemId,
      userId,
    )
    .run();
  const updated = await db
    .prepare("SELECT * FROM meal_items WHERE id = ? AND user_id = ?")
    .bind(itemId, userId)
    .first<Record<string, unknown>>();
  return mapItem(updated!);
}

export async function deleteMealItem(db: D1Database, userId: number, itemId: number): Promise<void> {
  const row = await db
    .prepare("SELECT id, meal_id FROM meal_items WHERE id = ? AND user_id = ?")
    .bind(itemId, userId)
    .first<{ id: number; meal_id: number }>();
  if (!row) throw new HttpError("Блюдо не найдено", 404);
  await db.prepare("DELETE FROM meal_items WHERE id = ? AND user_id = ?").bind(itemId, userId).run();
  const left = await db
    .prepare("SELECT COUNT(*) as n FROM meal_items WHERE meal_id = ? AND user_id = ?")
    .bind(row.meal_id, userId)
    .first<{ n: number }>();
  if (!left?.n) {
    await db.prepare("DELETE FROM meals WHERE id = ? AND user_id = ?").bind(row.meal_id, userId).run();
  }
}

export async function historyRange(db: D1Database, userId: number, from: string, to: string, today?: string): Promise<HistoryDay[]> {
  const settings = await getSettings(db, userId);
  const actualToday =
    today ||
    logicalTodayInTimeZone(
      settings.timezone || "Asia/Yerevan",
      settings.day_cutoff_hour || 0,
      new Date(),
      settings.day_cutoff_min || 0,
    );
  const kcalTarget = activeKcalTarget(settings);
  const days = eachDate(from, to);

  const meals = await db
    .prepare(
      `SELECT meals.date as date,
              COUNT(DISTINCT meals.id) as meal_count,
              SUM(meal_items.kcal) as kcal,
              SUM(meal_items.protein_g) as protein_g,
              SUM(meal_items.fat_g) as fat_g,
              SUM(meal_items.carbs_g) as carbs_g
       FROM meals JOIN meal_items ON meal_items.meal_id = meals.id
       WHERE meals.user_id = ? AND meal_items.user_id = ? AND meals.date >= ? AND meals.date <= ?
       GROUP BY meals.date`,
    )
    .bind(userId, userId, from, to)
    .all<Record<string, number | string>>();
  const metrics = await db
    .prepare("SELECT date, steps, sleep_minutes FROM daily_metrics WHERE user_id = ? AND date >= ? AND date <= ?")
    .bind(userId, from, to)
    .all<{ date: string; steps: number | null; sleep_minutes: number | null }>()
    .catch(() =>
      db
        .prepare("SELECT date, steps, NULL as sleep_minutes FROM daily_metrics WHERE user_id = ? AND date >= ? AND date <= ?")
        .bind(userId, from, to)
        .all<{ date: string; steps: number | null; sleep_minutes: number | null }>(),
    );
  const weights = await db
    .prepare("SELECT date, weight_kg FROM weight_logs WHERE user_id = ? AND date >= ? AND date <= ? ORDER BY id ASC")
    .bind(userId, from, to)
    .all<{ date: string; weight_kg: number }>();
  const checkins = await db
    .prepare("SELECT date, sleep_hours, energy, mood FROM health_checkins WHERE user_id = ? AND date >= ? AND date <= ?")
    .bind(userId, from, to)
    .all<{ date: string; sleep_hours: number | null; energy: number | null; mood: number | null }>();
  const waters = await db
    .prepare("SELECT date, ml FROM water_logs WHERE user_id = ? AND date >= ? AND date <= ?")
    .bind(userId, from, to)
    .all<{ date: string; ml: number }>()
    .catch(() => ({ results: [] as Array<{ date: string; ml: number }> }));

  const mealMap = new Map((meals.results ?? []).map((row) => [String(row.date), row]));
  const stepMap = new Map((metrics.results ?? []).map((row) => [row.date, row.steps]));
  const sleepMetricMap = new Map<string, number>();
  for (const row of metrics.results ?? []) {
    if (row.sleep_minutes != null && Number(row.sleep_minutes) > 0) {
      sleepMetricMap.set(row.date, Math.round((Number(row.sleep_minutes) / 60) * 10) / 10);
    }
  }
  const weightMap = new Map<string, number>();
  for (const row of weights.results ?? []) weightMap.set(row.date, row.weight_kg);
  const checkinMap = new Map((checkins.results ?? []).map((row) => [row.date, row]));
  const waterMap = new Map((waters.results ?? []).map((row) => [row.date, row.ml]));

  return days.map((date) => {
    const meal = mealMap.get(date);
    const hasMeals = Boolean(meal && Number(meal.meal_count || 0) > 0);
    const ci = checkinMap.get(date);
    return {
      date,
      has_meals: hasMeals,
      is_today: date === actualToday,
      kcal: hasMeals ? Math.round(Number(meal?.kcal || 0)) : null,
      protein_g: hasMeals ? Math.round(Number(meal?.protein_g || 0) * 10) / 10 : null,
      fat_g: hasMeals ? Math.round(Number(meal?.fat_g || 0) * 10) / 10 : null,
      carbs_g: hasMeals ? Math.round(Number(meal?.carbs_g || 0) * 10) / 10 : null,
      steps: stepMap.get(date) ?? null,
      weight_kg: weightMap.get(date) ?? null,
      sleep_hours: ci?.sleep_hours ?? sleepMetricMap.get(date) ?? null,
      energy: ci?.energy ?? null,
      mood: ci?.mood ?? null,
      water_ml: waterMap.has(date) ? Number(waterMap.get(date)) : null,
      kcal_target: kcalTarget,
      protein_target: settings.protein_g,
      fat_target: settings.fat_g,
      carbs_target: settings.carbs_g,
      steps_goal_min: settings.steps_goal_min,
      water_goal_ml: settings.water_goal_ml,
    };
  });
}

const TRAINING_FOCUSES: TrainingFocus[] = [
  "full_body",
  "glutes_legs",
  "chest_arms",
  "back_posture",
  "core_fatloss",
  "martial_arts",
];

function normalizeTrainingFocus(value: unknown): TrainingFocus {
  return TRAINING_FOCUSES.includes(value as TrainingFocus) ? (value as TrainingFocus) : "full_body";
}

export async function getHealthProfile(db: D1Database, userId: number): Promise<HealthProfile> {
  const row = await db.prepare("SELECT * FROM user_health_profile WHERE user_id = ?").bind(userId).first<Record<string, unknown>>();
  if (!row) {
    return {
      fitness_level: "beginner",
      injuries: "",
      constraints_notes: "",
      equipment: "walking_only",
      preferred_pace: "gentle",
      training_focus: "full_body",
      medical_notes: "",
      dietary_notes: "",
      allergies: "",
      disliked_foods: "",
      favorite_foods: "",
      preferred_cuisines: "",
      medical_conditions: "",
      delete_lab_source: true,
      updated_at: null,
    };
  }
  return {
    fitness_level: (row.fitness_level as HealthProfile["fitness_level"]) || "beginner",
    injuries: String(row.injuries || ""),
    constraints_notes: String(row.constraints_notes || ""),
    equipment: (row.equipment as HealthProfile["equipment"]) || "walking_only",
    preferred_pace: (row.preferred_pace as HealthProfile["preferred_pace"]) || "gentle",
    training_focus: normalizeTrainingFocus(row.training_focus),
    medical_notes: String(row.medical_notes || ""),
    dietary_notes: String(row.dietary_notes || ""),
    allergies: String(row.allergies || ""),
    disliked_foods: String(row.disliked_foods || ""),
    favorite_foods: String(row.favorite_foods || ""),
    preferred_cuisines: String(row.preferred_cuisines || ""),
    medical_conditions: String(row.medical_conditions || ""),
    delete_lab_source: asBool(row.delete_lab_source, true),
    updated_at: String(row.updated_at || ""),
  };
}

export async function saveHealthProfile(db: D1Database, userId: number, profile: HealthProfile): Promise<HealthProfile> {
  const now = new Date().toISOString();
  const focus = normalizeTrainingFocus(profile.training_focus);
  await db
    .prepare(
      `INSERT INTO user_health_profile (
        user_id, fitness_level, injuries, constraints_notes, equipment, preferred_pace, training_focus,
        medical_notes, dietary_notes, allergies, disliked_foods, favorite_foods, preferred_cuisines,
        medical_conditions, delete_lab_source, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        fitness_level = excluded.fitness_level,
        injuries = excluded.injuries,
        constraints_notes = excluded.constraints_notes,
        equipment = excluded.equipment,
        preferred_pace = excluded.preferred_pace,
        training_focus = excluded.training_focus,
        medical_notes = excluded.medical_notes,
        dietary_notes = excluded.dietary_notes,
        allergies = excluded.allergies,
        disliked_foods = excluded.disliked_foods,
        favorite_foods = excluded.favorite_foods,
        preferred_cuisines = excluded.preferred_cuisines,
        medical_conditions = excluded.medical_conditions,
        delete_lab_source = excluded.delete_lab_source,
        updated_at = excluded.updated_at`,
    )
    .bind(
      userId,
      profile.fitness_level,
      profile.injuries,
      profile.constraints_notes,
      profile.equipment,
      profile.preferred_pace,
      focus,
      profile.medical_notes,
      profile.dietary_notes,
      profile.allergies,
      profile.disliked_foods,
      profile.favorite_foods,
      profile.preferred_cuisines,
      profile.medical_conditions,
      profile.delete_lab_source ? 1 : 0,
      now,
    )
    .run();
  return getHealthProfile(db, userId);
}

export async function getCheckin(db: D1Database, userId: number, date: string): Promise<HealthCheckin | null> {
  const row = await db
    .prepare("SELECT * FROM health_checkins WHERE user_id = ? AND date = ?")
    .bind(userId, date)
    .first<Record<string, unknown>>();
  if (!row) return null;
  return {
    id: Number(row.id),
    date: String(row.date),
    energy: Number(row.energy),
    mood: Number(row.mood),
    sleep_hours: row.sleep_hours == null ? null : Number(row.sleep_hours),
    sleep_quality: row.sleep_quality == null ? null : Number(row.sleep_quality),
    soreness: row.soreness == null ? null : Number(row.soreness),
    notes: String(row.notes || ""),
  };
}

export async function saveCheckin(db: D1Database, userId: number, checkin: HealthCheckin): Promise<HealthCheckin> {
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO health_checkins (user_id, date, energy, mood, sleep_hours, sleep_quality, soreness, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, date) DO UPDATE SET
         energy = excluded.energy,
         mood = excluded.mood,
         sleep_hours = excluded.sleep_hours,
         sleep_quality = excluded.sleep_quality,
         soreness = excluded.soreness,
         notes = excluded.notes`,
    )
    .bind(
      userId,
      checkin.date,
      checkin.energy,
      checkin.mood,
      checkin.sleep_hours,
      checkin.sleep_quality,
      checkin.soreness,
      checkin.notes,
      now,
    )
    .run();
  return (await getCheckin(db, userId, checkin.date))!;
}

export async function saveWorkoutPlan(
  db: D1Database,
  userId: number,
  plan: WorkoutPlanPayload,
  model: string | null,
): Promise<WorkoutPlanRecord> {
  const now = new Date().toISOString();
  const normalizedDays = plan.days.map((day, dayIndex) => ({
    ...day,
    sessions: day.sessions.map((session, sIndex) => ({
      ...session,
      id: session.id || `d${dayIndex}-${session.key || `s${sIndex}`}`,
    })),
  }));
  const normalizedPlan: WorkoutPlanPayload = { ...plan, days: normalizedDays };
  await db
    .prepare(
      `INSERT INTO workout_plans (user_id, week_start, title, summary, plan_json, model, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, week_start) DO UPDATE SET
         title = excluded.title,
         summary = excluded.summary,
         plan_json = excluded.plan_json,
         model = excluded.model,
         created_at = excluded.created_at`,
    )
    .bind(userId, normalizedPlan.week_start, normalizedPlan.title, normalizedPlan.summary, JSON.stringify(normalizedPlan), model, now)
    .run();
  const saved = await db
    .prepare("SELECT * FROM workout_plans WHERE user_id = ? AND week_start = ?")
    .bind(userId, normalizedPlan.week_start)
    .first<Record<string, unknown>>();
  const planId = Number(saved!.id);
  await db.prepare("DELETE FROM workout_logs WHERE user_id = ? AND plan_id = ? AND completed = 0").bind(userId, planId).run();
  for (const day of normalizedPlan.days) {
    for (const session of day.sessions) {
      await db
        .prepare(
          `INSERT INTO workout_logs (user_id, plan_id, date, session_key, title, kind, duration_min, completed, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
           ON CONFLICT(user_id, date, session_key) DO UPDATE SET
             plan_id = excluded.plan_id,
             title = excluded.title,
             kind = excluded.kind,
             duration_min = excluded.duration_min,
             notes = excluded.notes
           WHERE workout_logs.completed = 0`,
        )
        .bind(userId, planId, day.date, session.key, session.title, session.kind, session.duration_min, session.notes)
        .run();
    }
  }
  return (await getWorkoutPlan(db, userId, normalizedPlan.week_start, normalizedPlan.days[0]?.date || normalizedPlan.week_start))!;
}

export async function listWorkoutChecks(
  db: D1Database,
  userId: number,
  weekStart: string,
): Promise<WorkoutCheckRecord[]> {
  const rows = await db
    .prepare(
      "SELECT week_start, day_index, item_id, done, updated_at FROM workout_checks WHERE user_id = ? AND week_start = ? ORDER BY day_index ASC, item_id ASC",
    )
    .bind(userId, weekStart)
    .all<Record<string, unknown>>()
    .catch(() => ({ results: [] as Record<string, unknown>[] }));
  return (rows.results ?? []).map((r) => ({
    week_start: String(r.week_start),
    day_index: Number(r.day_index),
    item_id: String(r.item_id),
    done: Boolean(r.done),
    updated_at: String(r.updated_at),
  }));
}

export async function setWorkoutCheck(
  db: D1Database,
  userId: number,
  weekStart: string,
  dayIndex: number,
  itemId: string,
  done: boolean,
): Promise<WorkoutCheckRecord[]> {
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO workout_checks (user_id, week_start, day_index, item_id, done, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, week_start, day_index, item_id) DO UPDATE SET
         done = excluded.done,
         updated_at = excluded.updated_at`,
    )
    .bind(userId, weekStart, dayIndex, itemId, done ? 1 : 0, now)
    .run();
  return listWorkoutChecks(db, userId, weekStart);
}

export async function getWorkoutPlan(
  db: D1Database,
  userId: number,
  weekStart: string,
  today?: string,
): Promise<WorkoutPlanRecord | null> {
  const settings = await getSettings(db, userId);
  const actualToday =
    today ||
    logicalTodayInTimeZone(
      settings.timezone || "Asia/Yerevan",
      settings.day_cutoff_hour || 0,
      new Date(),
      settings.day_cutoff_min || 0,
    );
  const rows = await db
    .prepare("SELECT * FROM workout_plans WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 5")
    .bind(userId)
    .all<Record<string, unknown>>();
  const candidates = rows.results ?? [];
  let row: Record<string, unknown> | undefined;
  let payload: WorkoutPlanPayload | undefined;

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(String(candidate.plan_json)) as WorkoutPlanPayload;
      if (Array.isArray(parsed.days) && parsed.days.some((d) => d.date === actualToday)) {
        row = candidate;
        payload = parsed;
        break;
      }
    } catch {
      // ignore malformed plan_json
    }
  }
  if (!row) {
    for (const candidate of candidates) {
      if (String(candidate.week_start) === weekStart) {
        try {
          row = candidate;
          payload = JSON.parse(String(candidate.plan_json)) as WorkoutPlanPayload;
          break;
        } catch {
          // ignore malformed plan_json
        }
      }
    }
  }
  if (!row || !payload) return null;

  const planWeekStart = payload.week_start || String(row.week_start);
  const logs = await db
    .prepare("SELECT * FROM workout_logs WHERE user_id = ? AND plan_id = ? ORDER BY date ASC, id ASC")
    .bind(userId, Number(row.id))
    .all<Record<string, unknown>>();
  const checks = await listWorkoutChecks(db, userId, planWeekStart);
  const todayCheckin = await getCheckin(db, userId, actualToday);
  const today_adaptation = buildTodayAdaptation(todayCheckin, settings.steps_goal_min);
  return {
    id: Number(row.id),
    model: (row.model as string) ?? null,
    created_at: String(row.created_at),
    ...payload,
    logs: (logs.results ?? []).map(mapLog),
    checks,
    today_adaptation,
  };
}

function mapLog(row: Record<string, unknown>): WorkoutLogRecord {
  return {
    id: Number(row.id),
    plan_id: row.plan_id == null ? null : Number(row.plan_id),
    date: String(row.date),
    session_key: String(row.session_key),
    title: String(row.title),
    kind: row.kind as WorkoutLogRecord["kind"],
    duration_min: row.duration_min == null ? null : Number(row.duration_min),
    completed: Boolean(row.completed),
    completed_at: (row.completed_at as string) ?? null,
    notes: String(row.notes || ""),
  };
}

export async function completeWorkout(
  db: D1Database,
  userId: number,
  logId: number,
  completed: boolean,
): Promise<WorkoutLogRecord> {
  const row = await db
    .prepare("SELECT * FROM workout_logs WHERE id = ? AND user_id = ?")
    .bind(logId, userId)
    .first<Record<string, unknown>>();
  if (!row) throw new HttpError("Тренировка не найдена", 404);
  await db
    .prepare("UPDATE workout_logs SET completed = ?, completed_at = ? WHERE id = ? AND user_id = ?")
    .bind(completed ? 1 : 0, completed ? new Date().toISOString() : null, logId, userId)
    .run();
  const updated = await db
    .prepare("SELECT * FROM workout_logs WHERE id = ? AND user_id = ?")
    .bind(logId, userId)
    .first<Record<string, unknown>>();
  return mapLog(updated!);
}

export async function refreshHabits(db: D1Database, userId: number, today: string) {
  const settings = await getSettings(db, userId);
  const from = addDaysIso(today, -40);
  const history = await historyRange(db, userId, from, today, today);
  const checkins = await db
    .prepare("SELECT date FROM health_checkins WHERE user_id = ? AND date >= ? AND date <= ?")
    .bind(userId, from, today)
    .all<{ date: string }>();
  const workouts = await db
    .prepare("SELECT date FROM workout_logs WHERE user_id = ? AND completed = 1 AND date >= ? AND date <= ?")
    .bind(userId, from, today)
    .all<{ date: string }>();
  const checkedRows = await db
    .prepare("SELECT week_start, day_index FROM workout_checks WHERE user_id = ? AND done = 1")
    .bind(userId)
    .all<{ week_start: string; day_index: number }>()
    .catch(() => ({ results: [] as Array<{ week_start: string; day_index: number }> }));
  const checkinSet = new Set((checkins.results ?? []).map((r) => r.date));
  const workoutSet = new Set((workouts.results ?? []).map((r) => r.date));
  for (const r of checkedRows.results ?? []) {
    const dt = addDaysIso(r.week_start, Number(r.day_index));
    if (dt >= from && dt <= today) workoutSet.add(dt);
  }
  const days: HabitDayInput[] = history.map((day) => ({
    date: day.date,
    meals: day.has_meals ? 1 : 0,
    protein_g: day.protein_g ?? 0,
    protein_target: settings.protein_g,
    steps: day.steps,
    steps_goal_min: settings.steps_goal_min,
    workout_done: workoutSet.has(day.date),
    checkin_done: checkinSet.has(day.date),
  }));
  const mealsTotal = await db.prepare("SELECT COUNT(*) as n FROM meals WHERE user_id = ?").bind(userId).first<{ n: number }>();
  const photoMeals = await db
    .prepare("SELECT COUNT(*) as n FROM meals WHERE user_id = ? AND source = 'photo'")
    .bind(userId)
    .first<{ n: number }>();
  const checkinCount = await db
    .prepare("SELECT COUNT(*) as n FROM health_checkins WHERE user_id = ?")
    .bind(userId)
    .first<{ n: number }>();
  const workoutCount = await db
    .prepare("SELECT COUNT(*) as n FROM workout_logs WHERE user_id = ? AND completed = 1")
    .bind(userId)
    .first<{ n: number }>();
  const earnedRows = await db
    .prepare("SELECT badge_key, earned_at FROM achievements WHERE user_id = ?")
    .bind(userId)
    .all<{ badge_key: string; earned_at: string }>();
  const already = new Set((earnedRows.results ?? []).map((r) => r.badge_key));
  const preview = computeHabits(today, days, earnedRows.results ?? []);
  const fresh = newlyEarnedBadges({
    mealsTotal: mealsTotal?.n ?? 0,
    photoMeals: photoMeals?.n ?? 0,
    checkins: checkinCount?.n ?? 0,
    workoutsDone: workoutCount?.n ?? 0,
    loggingStreak: preview.logging_streak,
    proteinHitEver: history.some((d) => d.has_meals && proteinHit(d.protein_g ?? 0, settings.protein_g)),
    stepsHitEver: history.some((d) => (d.steps ?? 0) >= settings.steps_goal_min),
    already,
  });
  const now = new Date().toISOString();
  for (const key of fresh) {
    await db.prepare("INSERT OR IGNORE INTO achievements (user_id, badge_key, earned_at) VALUES (?, ?, ?)").bind(userId, key, now).run();
  }
  const earned = await db
    .prepare("SELECT badge_key, earned_at FROM achievements WHERE user_id = ?")
    .bind(userId)
    .all<{ badge_key: string; earned_at: string }>();
  return computeHabits(today, days, earned.results ?? []);
}

export async function userToday(db: D1Database, userId: number, fallbackTz: string): Promise<string> {
  const settings = await getSettings(db, userId);
  return logicalTodayInTimeZone(
    settings.timezone || fallbackTz,
    settings.day_cutoff_hour || 0,
    new Date(),
    settings.day_cutoff_min || 0,
  );
}

export async function recentFoodNames(db: D1Database, userId: number): Promise<string[]> {
  const rows = await db
    .prepare(
      `SELECT meal_items.name as name, COUNT(*) as n
       FROM meal_items WHERE user_id = ?
       GROUP BY meal_items.name ORDER BY n DESC LIMIT 8`,
    )
    .bind(userId)
    .all<{ name: string }>();
  return (rows.results ?? []).map((r) => sanitizeDishName(r.name));
}

// --- Water ---
export async function getWater(db: D1Database, userId: number, date: string): Promise<number> {
  const row = await db
    .prepare("SELECT ml FROM water_logs WHERE user_id = ? AND date = ?")
    .bind(userId, date)
    .first<{ ml: number }>()
    .catch(() => null);
  return row ? Number(row.ml) : 0;
}

export async function setWater(db: D1Database, userId: number, date: string, ml: number): Promise<number> {
  const clamped = Math.max(0, Math.min(8000, Math.round(ml)));
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO water_logs (user_id, date, ml, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, date) DO UPDATE SET ml = excluded.ml, updated_at = excluded.updated_at`,
    )
    .bind(userId, date, clamped, now)
    .run();
  return clamped;
}

// --- Cycle ---
export async function getCycleLog(db: D1Database, userId: number, date: string): Promise<CycleLogRecord | null> {
  const row = await db
    .prepare("SELECT date, phase, symptoms, notes FROM cycle_logs WHERE user_id = ? AND date = ?")
    .bind(userId, date)
    .first<{ date: string; phase: CyclePhase; symptoms: string; notes: string }>()
    .catch(() => null);
  return row ?? null;
}

export async function saveCycleLog(db: D1Database, userId: number, log: CycleLogRecord): Promise<CycleLogRecord> {
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO cycle_logs (user_id, date, phase, symptoms, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, date) DO UPDATE SET
         phase = excluded.phase,
         symptoms = excluded.symptoms,
         notes = excluded.notes`,
    )
    .bind(userId, log.date, log.phase, log.symptoms, log.notes, now)
    .run();
  return (await getCycleLog(db, userId, log.date))!;
}

// --- Medical markers ---
export async function getMedicalMarkers(db: D1Database, userId: number): Promise<MedicalMarker[]> {
  const rows = await db
    .prepare("SELECT id, name, value, unit, measured_at, reference_range, status, confirmed, created_at FROM medical_markers WHERE user_id = ? ORDER BY measured_at DESC, id DESC")
    .bind(userId)
    .all<Record<string, unknown>>()
    .catch(() => ({ results: [] as Record<string, unknown>[] }));
  return (rows.results ?? []).map((r) => ({
    id: Number(r.id),
    name: String(r.name),
    value: String(r.value),
    unit: String(r.unit || ""),
    measured_at: String(r.measured_at || ""),
    reference_range: String(r.reference_range || ""),
    status: (["normal", "low", "high", "attention"].includes(String(r.status)) ? String(r.status) : "normal") as MarkerStatus,
    confirmed: Boolean(r.confirmed),
    created_at: String(r.created_at || ""),
  }));
}

export async function saveMedicalMarkers(db: D1Database, userId: number, markers: MedicalMarker[]): Promise<MedicalMarker[]> {
  const now = new Date().toISOString();
  for (const m of markers) {
    if (!m.name.trim() || !m.value.trim()) continue;
    await db
      .prepare(
        `INSERT INTO medical_markers (user_id, name, value, unit, measured_at, reference_range, status, confirmed, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      )
      .bind(userId, m.name.trim().slice(0, 80), m.value.trim().slice(0, 40), (m.unit || "").trim().slice(0, 24), m.measured_at || now.slice(0, 10), (m.reference_range || "").trim().slice(0, 40), m.status || "normal", now)
      .run();
  }
  return getMedicalMarkers(db, userId);
}

export async function deleteMedicalMarker(db: D1Database, userId: number, id: number): Promise<void> {
  const row = await db.prepare("SELECT id FROM medical_markers WHERE id = ? AND user_id = ?").bind(id, userId).first();
  if (!row) throw new HttpError("Показатель не найден", 404);
  await db.prepare("DELETE FROM medical_markers WHERE id = ? AND user_id = ?").bind(id, userId).run();
}

export async function medicalFlagsSummary(db: D1Database, userId: number): Promise<string> {
  const profile = await getHealthProfile(db, userId);
  const markers = await getMedicalMarkers(db, userId);
  const flagged = markers
    .filter((m) => m.confirmed !== false && m.status !== "normal")
    .slice(0, 6)
    .map((m) => `${m.name}: ${m.value} ${m.unit} (${m.status === "low" ? "ниже нормы" : m.status === "high" ? "выше нормы" : "внимание"})`);
  const parts = [profile.medical_conditions, profile.medical_notes, ...flagged].filter(Boolean);
  return parts.join("; ").slice(0, 900);
}

// --- Coach cache ---
export async function getCoachCache(db: D1Database, userId: number, date: string) {
  return db
    .prepare("SELECT state_hash, advice_text, model, created_at FROM coach_cache WHERE user_id = ? AND date = ?")
    .bind(userId, date)
    .first<{ state_hash: string; advice_text: string; model: string; created_at: string }>()
    .catch(() => null);
}

export async function saveCoachCache(
  db: D1Database,
  userId: number,
  date: string,
  stateHash: string,
  adviceText: string,
  model: string,
): Promise<void> {
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO coach_cache (user_id, date, state_hash, advice_text, model, created_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, date) DO UPDATE SET
         state_hash = excluded.state_hash,
         advice_text = excluded.advice_text,
         model = excluded.model,
         created_at = excluded.created_at`,
    )
    .bind(userId, date, stateHash, adviceText, model, now)
    .run();
}

// --- Favorites ---
export async function listFavorites(db: D1Database, userId: number): Promise<FavoriteMeal[]> {
  const rows = await db
    .prepare("SELECT id, title, meal_type, items_json, uses_count, updated_at FROM favorite_meals WHERE user_id = ? ORDER BY uses_count DESC, updated_at DESC LIMIT 30")
    .bind(userId)
    .all<Record<string, unknown>>()
    .catch(() => ({ results: [] as Record<string, unknown>[] }));
  return (rows.results ?? []).map((r) => ({
    id: Number(r.id),
    title: sanitizeDishName(String(r.title)),
    meal_type: (r.meal_type as MealType) || "snack",
    items: JSON.parse(String(r.items_json || "[]")) as RecognitionItem[],
    uses_count: Number(r.uses_count || 1),
    updated_at: String(r.updated_at || ""),
  }));
}

export async function saveFavorite(
  db: D1Database,
  userId: number,
  title: string,
  mealType: MealType,
  items: RecognitionItem[],
): Promise<FavoriteMeal[]> {
  const now = new Date().toISOString();
  const cleanTitle = sanitizeDishName(title).slice(0, 80) || "Любимое блюдо";
  const existing = await db
    .prepare("SELECT id, uses_count FROM favorite_meals WHERE user_id = ? AND LOWER(title) = LOWER(?) LIMIT 1")
    .bind(userId, cleanTitle)
    .first<{ id: number; uses_count: number }>();
  if (existing) {
    await db
      .prepare(
        "UPDATE favorite_meals SET title = ?, meal_type = ?, items_json = ?, uses_count = ?, updated_at = ? WHERE id = ? AND user_id = ?",
      )
      .bind(cleanTitle, mealType, JSON.stringify(items), Number(existing.uses_count || 1) + 1, now, existing.id, userId)
      .run();
  } else {
    await db
      .prepare(
        `INSERT INTO favorite_meals (user_id, title, meal_type, items_json, uses_count, updated_at)
         VALUES (?, ?, ?, ?, 1, ?)`,
      )
      .bind(userId, cleanTitle, mealType, JSON.stringify(items), now)
      .run();
  }
  return listFavorites(db, userId);
}

export async function deleteFavorite(db: D1Database, userId: number, id: number): Promise<void> {
  const row = await db.prepare("SELECT id FROM favorite_meals WHERE id = ? AND user_id = ?").bind(id, userId).first();
  if (!row) throw new HttpError("Избранное блюдо не найдено", 404);
  await db.prepare("DELETE FROM favorite_meals WHERE id = ? AND user_id = ?").bind(id, userId).run();
}

// --- Cleanup test days strictly scoped by user_id ---
export async function deleteDataInRange(db: D1Database, userId: number, from: string, to: string): Promise<{ deleted_meals: number }> {
  const mealRows = await db
    .prepare("SELECT id FROM meals WHERE user_id = ? AND date >= ? AND date <= ?")
    .bind(userId, from, to)
    .all<{ id: number }>();
  const mealIds = (mealRows.results ?? []).map((r) => Number(r.id));
  if (mealIds.length > 0) {
    const placeholders = mealIds.map(() => "?").join(",");
    await db
      .prepare(`DELETE FROM meal_items WHERE user_id = ? AND meal_id IN (${placeholders})`)
      .bind(userId, ...mealIds)
      .run();
  }
  await db.prepare("DELETE FROM meals WHERE user_id = ? AND date >= ? AND date <= ?").bind(userId, from, to).run();
  await db.prepare("DELETE FROM weight_logs WHERE user_id = ? AND date >= ? AND date <= ?").bind(userId, from, to).run();
  await db.prepare("DELETE FROM daily_metrics WHERE user_id = ? AND date >= ? AND date <= ?").bind(userId, from, to).run();
  await db.prepare("DELETE FROM health_checkins WHERE user_id = ? AND date >= ? AND date <= ?").bind(userId, from, to).run();
  await db.prepare("DELETE FROM water_logs WHERE user_id = ? AND date >= ? AND date <= ?").bind(userId, from, to).run().catch(() => {});
  await db.prepare("DELETE FROM cycle_logs WHERE user_id = ? AND date >= ? AND date <= ?").bind(userId, from, to).run().catch(() => {});
  await db.prepare("DELETE FROM coach_cache WHERE user_id = ? AND date >= ? AND date <= ?").bind(userId, from, to).run().catch(() => {});
  const latestWeight = await db
    .prepare("SELECT weight_kg FROM weight_logs WHERE user_id = ? ORDER BY date DESC, id DESC LIMIT 1")
    .bind(userId)
    .first<{ weight_kg: number }>();
  if (latestWeight?.weight_kg != null) {
    await db.prepare("UPDATE users SET weight_kg = ? WHERE id = ?").bind(latestWeight.weight_kg, userId).run();
  }
  return { deleted_meals: mealIds.length };
}

export async function exportUserData(db: D1Database, userId: number) {
  const meals = await db.prepare("SELECT * FROM meals WHERE user_id = ? ORDER BY date, id").bind(userId).all();
  const items = await db.prepare("SELECT * FROM meal_items WHERE user_id = ? ORDER BY id").bind(userId).all();
  const weights = await db.prepare("SELECT * FROM weight_logs WHERE user_id = ? ORDER BY date, id").bind(userId).all();
  const metrics = await db.prepare("SELECT * FROM daily_metrics WHERE user_id = ? ORDER BY date").bind(userId).all();
  const checkins = await db.prepare("SELECT * FROM health_checkins WHERE user_id = ? ORDER BY date").bind(userId).all();
  const workouts = await db.prepare("SELECT * FROM workout_logs WHERE user_id = ? ORDER BY date, id").bind(userId).all();
  const markers = await getMedicalMarkers(db, userId);
  const favorites = await listFavorites(db, userId);
  const water = await db.prepare("SELECT * FROM water_logs WHERE user_id = ? ORDER BY date").bind(userId).all().catch(() => ({ results: [] }));
  const cycle = await db.prepare("SELECT * FROM cycle_logs WHERE user_id = ? ORDER BY date").bind(userId).all().catch(() => ({ results: [] }));
  const settings = await getSettings(db, userId);
  const profile = await getHealthProfile(db, userId);
  return {
    settings,
    profile,
    meals: meals.results ?? [],
    meal_items: items.results ?? [],
    weights: weights.results ?? [],
    metrics: metrics.results ?? [],
    checkins: checkins.results ?? [],
    workouts: workouts.results ?? [],
    medical_markers: markers,
    favorite_meals: favorites,
    water_logs: water.results ?? [],
    cycle_logs: cycle.results ?? [],
  };
}
