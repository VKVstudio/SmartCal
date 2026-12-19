import { computeHabits, newlyEarnedBadges, proteinHit, type HabitDayInput } from "../../shared/habits";
import {
  addDaysIso,
  applyPortionMath,
  capitalizeDishName,
  derivePer100g,
  eachDate,
  remainingTotals,
  roundTotals,
  sumItems,
  todayInTimeZone,
} from "../../shared/nutrition";
import type {
  HealthCheckin,
  HealthProfile,
  HistoryDay,
  MealItemRecord,
  MealRecord,
  MealSource,
  MealType,
  NutritionSource,
  Per100g,
  RecognitionItem,
  SummaryResponse,
  UserSettings,
  WorkoutLogRecord,
  WorkoutPlanPayload,
  WorkoutPlanRecord,
} from "../../shared/types";
import { HttpError } from "./http";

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
    holiday_mode: Boolean(row.holiday_mode),
    advice_voice: Boolean(row.advice_voice),
    timezone: String(row.timezone || "Asia/Yerevan"),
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
       WHERE meals.user_id = ? AND meals.date = ?
       ORDER BY meal_items.id ASC`,
    )
    .bind(userId, date)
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
  return value === "label" ? "label" : "estimated";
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
    name: String(row.name),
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
    corrected: Boolean(row.corrected),
  };
}

export function prepareMealItem(item: RecognitionItem & Partial<MealItemRecord>): RecognitionItem & Partial<MealItemRecord> {
  const prepared = applyPortionMath(
    {
      grams: Number(item.grams) || 0,
      kcal: Number(item.kcal) || 0,
      protein_g: Number(item.protein_g) || 0,
      fat_g: Number(item.fat_g) || 0,
      carbs_g: Number(item.carbs_g) || 0,
      fiber_g: Number(item.fiber_g) || 0,
      per_100g: item.per_100g,
      source: item.source === "label" ? "label" : "estimated",
    },
    Number(item.grams) || 0,
  );
  return {
    ...item,
    name: capitalizeDishName(item.name || "Блюдо") || "Блюдо",
    grams: prepared.grams,
    kcal: prepared.kcal,
    protein_g: prepared.protein_g,
    fat_g: prepared.fat_g,
    carbs_g: prepared.carbs_g,
    fiber_g: prepared.fiber_g ?? 0,
    per_100g: prepared.per_100g ?? derivePer100g(prepared),
    source: prepared.source === "label" ? "label" : "estimated",
    kcal_warning: Boolean(prepared.kcal_warning),
  };
}

export async function getSummary(db: D1Database, userId: number, date: string): Promise<SummaryResponse> {
  const settings = await getSettings(db, userId);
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
  return {
    date,
    holiday_mode: settings.holiday_mode,
    targets: {
      kcal: kcalTarget,
      protein_g: settings.protein_g,
      fat_g: settings.fat_g,
      carbs_g: settings.carbs_g,
      steps_goal_min: settings.steps_goal_min,
      steps_goal_max: settings.steps_goal_max,
    },
    eaten,
    remaining: remainingTotals(
      { kcal: kcalTarget, protein_g: settings.protein_g, fat_g: settings.fat_g, carbs_g: settings.carbs_g },
      eaten,
    ),
    steps: metrics?.steps ?? null,
    weight_kg: weight?.weight_kg ?? null,
    meals,
    advice: null,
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
    await db
      .prepare(
        `INSERT INTO meal_items (
          meal_id, user_id, name, grams, kcal, protein_g, fat_g, carbs_g, fiber_g,
          per100_kcal, per100_protein_g, per100_fat_g, per100_carbs_g, per100_fiber_g,
          nutrition_source, kcal_warning, confidence,
          ai_name, ai_grams, ai_kcal, ai_protein_g, ai_fat_g, ai_carbs_g, corrected
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        item.source === "label" ? "label" : "estimated",
        item.kcal_warning ? 1 : 0,
        item.confidence ?? null,
        item.ai_name ?? item.name,
        item.ai_grams ?? item.grams,
        item.ai_kcal ?? item.kcal,
        item.ai_protein_g ?? item.protein_g,
        item.ai_fat_g ?? item.fat_g,
        item.ai_carbs_g ?? item.carbs_g,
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
    name: capitalizeDishName(patch.name ?? current.name) || current.name,
    grams: scaled.grams,
    kcal: scaled.kcal,
    protein_g: scaled.protein_g,
    fat_g: scaled.fat_g,
    carbs_g: scaled.carbs_g,
    fiber_g: scaled.fiber_g ?? 0,
    per_100g: scaled.per_100g ?? current.per_100g,
    source: scaled.source === "label" ? "label" : current.source,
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

export async function historyRange(db: D1Database, userId: number, from: string, to: string): Promise<HistoryDay[]> {
  const settings = await getSettings(db, userId);
  const kcalTarget = activeKcalTarget(settings);
  const days = eachDate(from, to);
  const meals = await db
    .prepare(
      `SELECT meals.date as date,
              SUM(meal_items.kcal) as kcal,
              SUM(meal_items.protein_g) as protein_g,
              SUM(meal_items.fat_g) as fat_g,
              SUM(meal_items.carbs_g) as carbs_g
       FROM meals JOIN meal_items ON meal_items.meal_id = meals.id
       WHERE meals.user_id = ? AND meals.date >= ? AND meals.date <= ?
       GROUP BY meals.date`,
    )
    .bind(userId, from, to)
    .all<Record<string, number | string>>();
  const metrics = await db
    .prepare("SELECT date, steps FROM daily_metrics WHERE user_id = ? AND date >= ? AND date <= ?")
    .bind(userId, from, to)
    .all<{ date: string; steps: number | null }>();
  const weights = await db
    .prepare("SELECT date, weight_kg FROM weight_logs WHERE user_id = ? AND date >= ? AND date <= ? ORDER BY id ASC")
    .bind(userId, from, to)
    .all<{ date: string; weight_kg: number }>();
  const mealMap = new Map((meals.results ?? []).map((row) => [String(row.date), row]));
  const stepMap = new Map((metrics.results ?? []).map((row) => [row.date, row.steps]));
  const weightMap = new Map<string, number>();
  for (const row of weights.results ?? []) weightMap.set(row.date, row.weight_kg);
  return days.map((date) => {
    const meal = mealMap.get(date);
    return {
      date,
      kcal: Number(meal?.kcal || 0),
      protein_g: Number(meal?.protein_g || 0),
      fat_g: Number(meal?.fat_g || 0),
      carbs_g: Number(meal?.carbs_g || 0),
      steps: stepMap.get(date) ?? null,
      weight_kg: weightMap.get(date) ?? null,
      kcal_target: kcalTarget,
      protein_target: settings.protein_g,
    };
  });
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
      medical_notes: "",
      dietary_notes: "",
      updated_at: null,
    };
  }
  return {
    fitness_level: (row.fitness_level as HealthProfile["fitness_level"]) || "beginner",
    injuries: String(row.injuries || ""),
    constraints_notes: String(row.constraints_notes || ""),
    equipment: (row.equipment as HealthProfile["equipment"]) || "walking_only",
    preferred_pace: (row.preferred_pace as HealthProfile["preferred_pace"]) || "gentle",
    medical_notes: String(row.medical_notes || ""),
    dietary_notes: String(row.dietary_notes || ""),
    updated_at: String(row.updated_at || ""),
  };
}

export async function saveHealthProfile(db: D1Database, userId: number, profile: HealthProfile): Promise<HealthProfile> {
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO user_health_profile (
        user_id, fitness_level, injuries, constraints_notes, equipment, preferred_pace, medical_notes, dietary_notes, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        fitness_level = excluded.fitness_level,
        injuries = excluded.injuries,
        constraints_notes = excluded.constraints_notes,
        equipment = excluded.equipment,
        preferred_pace = excluded.preferred_pace,
        medical_notes = excluded.medical_notes,
        dietary_notes = excluded.dietary_notes,
        updated_at = excluded.updated_at`,
    )
    .bind(
      userId,
      profile.fitness_level,
      profile.injuries,
      profile.constraints_notes,
      profile.equipment,
      profile.preferred_pace,
      profile.medical_notes,
      profile.dietary_notes,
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
    .bind(userId, plan.week_start, plan.title, plan.summary, JSON.stringify(plan), model, now)
    .run();
  const saved = await db
    .prepare("SELECT * FROM workout_plans WHERE user_id = ? AND week_start = ?")
    .bind(userId, plan.week_start)
    .first<Record<string, unknown>>();
  const planId = Number(saved!.id);
  await db.prepare("DELETE FROM workout_logs WHERE user_id = ? AND plan_id = ? AND completed = 0").bind(userId, planId).run();
  for (const day of plan.days) {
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
             notes = excluded.notes`,
        )
        .bind(userId, planId, day.date, session.key, session.title, session.kind, session.duration_min, session.notes)
        .run();
    }
  }
  return (await getWorkoutPlan(db, userId, plan.week_start))!;
}

export async function getWorkoutPlan(db: D1Database, userId: number, weekStart: string): Promise<WorkoutPlanRecord | null> {
  const row = await db
    .prepare("SELECT * FROM workout_plans WHERE user_id = ? AND week_start = ?")
    .bind(userId, weekStart)
    .first<Record<string, unknown>>();
  if (!row) return null;
  const payload = JSON.parse(String(row.plan_json)) as WorkoutPlanPayload;
  const logs = await db
    .prepare("SELECT * FROM workout_logs WHERE user_id = ? AND plan_id = ? ORDER BY date ASC, id ASC")
    .bind(userId, Number(row.id))
    .all<Record<string, unknown>>();
  return {
    id: Number(row.id),
    model: (row.model as string) ?? null,
    created_at: String(row.created_at),
    ...payload,
    logs: (logs.results ?? []).map(mapLog),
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
  const history = await historyRange(db, userId, from, today);
  const checkins = await db
    .prepare("SELECT date FROM health_checkins WHERE user_id = ? AND date >= ? AND date <= ?")
    .bind(userId, from, today)
    .all<{ date: string }>();
  const workouts = await db
    .prepare("SELECT date FROM workout_logs WHERE user_id = ? AND completed = 1 AND date >= ? AND date <= ?")
    .bind(userId, from, today)
    .all<{ date: string }>();
  const checkinSet = new Set((checkins.results ?? []).map((r) => r.date));
  const workoutSet = new Set((workouts.results ?? []).map((r) => r.date));
  const days: HabitDayInput[] = history.map((day) => ({
    date: day.date,
    meals: day.kcal > 0 ? 1 : 0,
    protein_g: day.protein_g,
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
    proteinHitEver: history.some((d) => proteinHit(d.protein_g, settings.protein_g)),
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
  return todayInTimeZone(settings.timezone || fallbackTz);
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
  return (rows.results ?? []).map((r) => r.name);
}

export async function exportUserData(db: D1Database, userId: number) {
  const meals = await db.prepare("SELECT * FROM meals WHERE user_id = ? ORDER BY date, id").bind(userId).all();
  const items = await db.prepare("SELECT * FROM meal_items WHERE user_id = ? ORDER BY id").bind(userId).all();
  const weights = await db.prepare("SELECT * FROM weight_logs WHERE user_id = ? ORDER BY date, id").bind(userId).all();
  const metrics = await db.prepare("SELECT * FROM daily_metrics WHERE user_id = ? ORDER BY date").bind(userId).all();
  const checkins = await db.prepare("SELECT * FROM health_checkins WHERE user_id = ? ORDER BY date").bind(userId).all();
  const workouts = await db.prepare("SELECT * FROM workout_logs WHERE user_id = ? ORDER BY date, id").bind(userId).all();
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
  };
}
