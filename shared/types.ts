export type MealType = "breakfast" | "lunch" | "dinner" | "snack";
export type MealSource = "photo" | "text" | "voice" | "repeat" | "manual";
export type NutritionSource = "label" | "estimated";
export type ImageType =
  | "plate"
  | "nutrition_label"
  | "packaging_front"
  | "receipt_or_screen"
  | "unreadable"
  | "not_food";
export type PhotoModeHint = "auto" | "plate" | "label";
export type Sex = "male" | "female" | "other";
export type FitnessLevel = "beginner" | "intermediate" | "advanced";
export type Equipment = "walking_only" | "home" | "gym";
export type PreferredPace = "gentle" | "moderate" | "steady";
export type WorkoutKind = "walk" | "strength" | "mobility" | "recovery" | "cardio";

export interface Per100g {
  kcal: number;
  protein_g: number;
  fat_g: number;
  carbs_g: number;
  fiber_g: number;
}

export interface RecognitionItem {
  name: string;
  grams: number;
  kcal: number;
  protein_g: number;
  fat_g: number;
  carbs_g: number;
  fiber_g: number;
  per_100g: Per100g;
  source: NutritionSource;
  kcal_warning: boolean;
  confidence: number;
  notes: string;
}

export interface RecognitionTotals {
  kcal: number;
  protein_g: number;
  fat_g: number;
  carbs_g: number;
}

export interface RecognitionResult {
  items: RecognitionItem[];
  total: RecognitionTotals;
  meal_guess: string;
  needs_clarification: boolean;
  clarification_question: string;
  notes: string;
  image_type: ImageType | null;
  reject: boolean;
  reject_message: string;
}

export interface AnalyzeResponse extends RecognitionResult {
  demo: boolean;
  model: string;
  source: MealSource;
  raw_input: string;
}

export interface UserPublic {
  id: number;
  username: string;
  display_name: string;
  height_cm: number | null;
  birth_year: number | null;
  sex: Sex | null;
  weight_kg: number | null;
  onboarding_complete: boolean;
}

export interface UserSettings {
  kcal_target: number;
  protein_g: number;
  fat_g: number;
  carbs_g: number;
  steps_goal_min: number;
  steps_goal_max: number;
  maintenance_kcal: number;
  holiday_mode: boolean;
  advice_voice: boolean;
  timezone: string;
}

export interface MealItemRecord {
  id: number;
  meal_id: number;
  name: string;
  grams: number;
  kcal: number;
  protein_g: number;
  fat_g: number;
  carbs_g: number;
  fiber_g: number;
  per_100g: Per100g;
  source: NutritionSource;
  kcal_warning: boolean;
  confidence: number | null;
  ai_name: string | null;
  ai_grams: number | null;
  ai_kcal: number | null;
  ai_protein_g: number | null;
  ai_fat_g: number | null;
  ai_carbs_g: number | null;
  corrected: boolean;
}

export interface MealRecord {
  id: number;
  eaten_at: string;
  date: string;
  meal_type: MealType;
  source: MealSource;
  raw_input: string | null;
  model: string | null;
  created_at: string;
  items: MealItemRecord[];
}

export interface SummaryResponse {
  date: string;
  holiday_mode: boolean;
  targets: {
    kcal: number;
    protein_g: number;
    fat_g: number;
    carbs_g: number;
    steps_goal_min: number;
    steps_goal_max: number;
  };
  eaten: RecognitionTotals;
  remaining: RecognitionTotals;
  steps: number | null;
  weight_kg: number | null;
  meals: MealRecord[];
  advice: string | null;
}

export interface HistoryDay {
  date: string;
  kcal: number;
  protein_g: number;
  fat_g: number;
  carbs_g: number;
  steps: number | null;
  weight_kg: number | null;
  kcal_target: number;
  protein_target: number;
}

export interface HealthProfile {
  fitness_level: FitnessLevel;
  injuries: string;
  constraints_notes: string;
  equipment: Equipment;
  preferred_pace: PreferredPace;
  medical_notes: string;
  dietary_notes: string;
  updated_at: string | null;
}

export interface HealthCheckin {
  id?: number;
  date: string;
  energy: number;
  mood: number;
  sleep_hours: number | null;
  sleep_quality: number | null;
  soreness: number | null;
  notes: string;
}

export interface WorkoutSession {
  key: string;
  title: string;
  kind: WorkoutKind;
  duration_min: number;
  notes: string;
}

export interface WorkoutDayPlan {
  date: string;
  weekday: string;
  focus: string;
  sessions: WorkoutSession[];
}

export interface WorkoutPlanPayload {
  week_start: string;
  title: string;
  summary: string;
  days: WorkoutDayPlan[];
}

export interface WorkoutLogRecord {
  id: number;
  plan_id: number | null;
  date: string;
  session_key: string;
  title: string;
  kind: WorkoutKind;
  duration_min: number | null;
  completed: boolean;
  completed_at: string | null;
  notes: string;
}

export interface WorkoutPlanRecord extends WorkoutPlanPayload {
  id: number;
  model: string | null;
  created_at: string;
  logs: WorkoutLogRecord[];
}

export interface BadgeRecord {
  key: string;
  title: string;
  hint: string;
  earned: boolean;
  earned_at: string | null;
}

export interface DailyMission {
  key: string;
  title: string;
  done: boolean;
}

export interface HabitsResponse {
  date: string;
  logging_streak: number;
  protein_streak: number;
  activity_streak: number;
  checkin_done: boolean;
  ring: {
    meals: boolean;
    protein: boolean;
    activity: boolean;
    checkin: boolean;
    workout: boolean;
  };
  missions: DailyMission[];
  badges: BadgeRecord[];
  cheer: string;
}

export interface CoachAdviceResponse {
  text: string;
  demo: boolean;
  model: string;
}

export const MEAL_TYPES: MealType[] = ["breakfast", "lunch", "dinner", "snack"];

export const IMAGE_TYPES: ImageType[] = [
  "plate",
  "nutrition_label",
  "packaging_front",
  "receipt_or_screen",
  "unreadable",
  "not_food",
];

export const BADGE_CATALOG: Array<{ key: string; title: string; hint: string }> = [
  { key: "first_meal", title: "Первая запись", hint: "Записал еду хотя бы раз" },
  { key: "first_photo", title: "Тарелка в кадре", hint: "Сохранил еду по фото" },
  { key: "first_checkin", title: "Как ты?", hint: "Сделал первый чек-ин самочувствия" },
  { key: "first_workout", title: "Пошёл", hint: "Отметил первую тренировку или прогулку" },
  { key: "streak_3", title: "Три дня рядом", hint: "Три дня подряд с записью еды" },
  { key: "streak_7", title: "Неделя в ритме", hint: "Семь дней подряд с записью еды" },
  { key: "protein_day", title: "Белок на месте", hint: "Закрыл белок в любой день" },
  { key: "steps_goal", title: "Шаги сделаны", hint: "Дошёл до нижней цели шагов" },
];
