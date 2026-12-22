export type MealType = "breakfast" | "second_breakfast" | "lunch" | "dinner" | "snack";
export type MealSource = "photo" | "text" | "voice" | "repeat" | "manual";
export type NutritionSource = "label" | "estimated" | "catalog";
export type SatietyProfile = "balanced" | "fast_carbs_solo" | "high_energy_density" | "protein_rich" | "gentle_gi";
export type HealthState = "calm" | "flare";
export type TrainingVenue = "outdoor" | "home" | "gym" | "mixed";
export type TrainingFocus =
  | "full_body"
  | "glutes_legs"
  | "chest_arms"
  | "back_posture"
  | "core_fatloss"
  | "martial_arts";
export type DevicePreset = "ticwatch_mobvoi";
export type ImageType =
  | "plate"
  | "nutrition_label"
  | "packaging_front"
  | "receipt_or_screen"
  | "unreadable"
  | "not_food";
export type PhotoModeHint = "auto" | "plate" | "label";
export type Sex = "male" | "female" | "other";
export type ActivityLevel = "sedentary" | "light" | "moderate" | "active";
export type GoalMode = "lose" | "maintain" | "gain" | "health";
export type ThemeMode = "light" | "dark" | "auto";
export type FitnessLevel = "beginner" | "intermediate" | "advanced";
export type Equipment = "walking_only" | "home_bodyweight" | "home_gear" | "gym" | "home";
export type PreferredPace = "gentle" | "moderate" | "steady";
export type WorkoutKind = "walk" | "strength" | "mobility" | "recovery" | "cardio";
export type MarkerStatus = "normal" | "low" | "high" | "attention";
export type CyclePhase = "menstrual" | "follicular" | "ovulation" | "luteal" | "unknown";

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
  satiety_profile?: SatietyProfile | null;
  catalog_key?: string | null;
  unit_label?: string | null;
  piece_grams?: number | null;
  variant?: string | null;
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
  clarification_questions?: string[];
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
  module_workouts: boolean;
  module_coach: boolean;
  coach_manual_only: boolean;
  module_missions: boolean;
  module_medical: boolean;
  module_water: boolean;
  module_cycle: boolean;
  water_goal_ml: number;
  activity_level: ActivityLevel;
  goal_mode: GoalMode;
  theme: ThemeMode;
  health_state: HealthState;
  health_state_since: string | null;
  training_venue: TrainingVenue;
  wake_time: string | null;
  device_preset: DevicePreset | null;
  week_rules_seen: boolean;
  cycle_hide_tips: boolean;
  cycle_last_start?: string | null;
  cycle_length?: number;
  weather_city?: string | null;
  push_enabled?: boolean;
  quiet_from?: string;
  quiet_to?: string;
  day_cutoff_hour?: number;
  day_cutoff_min?: number;
  target_weight_kg?: number | null;
  target_months?: number | null;
  goal_note?: string | null;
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
  satiety_profile?: SatietyProfile | null;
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
  today: string;
  is_today: boolean;
  holiday_mode: boolean;
  targets: {
    kcal: number;
    protein_g: number;
    fat_g: number;
    carbs_g: number;
    steps_goal_min: number;
    steps_goal_max: number;
    water_goal_ml: number;
  };
  eaten: RecognitionTotals;
  remaining: RecognitionTotals;
  steps: number | null;
  weight_kg: number | null;
  water_ml: number;
  meals: MealRecord[];
  advice: string | null;
  days_with_meals: string[];
  cycle?: CycleLogRecord | null;
}

export interface HistoryDay {
  date: string;
  has_meals: boolean;
  is_today: boolean;
  kcal: number | null;
  protein_g: number | null;
  fat_g: number | null;
  carbs_g: number | null;
  steps: number | null;
  weight_kg: number | null;
  sleep_hours: number | null;
  energy: number | null;
  mood: number | null;
  water_ml: number | null;
  kcal_target: number;
  protein_target: number;
  fat_target: number;
  carbs_target: number;
  steps_goal_min: number;
  water_goal_ml: number;
}

export interface HealthProfile {
  fitness_level: FitnessLevel;
  injuries: string;
  constraints_notes: string;
  equipment: Equipment;
  preferred_pace: PreferredPace;
  training_focus?: TrainingFocus;
  medical_notes: string;
  dietary_notes: string;
  allergies: string;
  disliked_foods: string;
  favorite_foods: string;
  preferred_cuisines: string;
  medical_conditions: string;
  delete_lab_source: boolean;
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

export interface MedicalMarker {
  id?: number;
  name: string;
  value: string;
  unit: string;
  measured_at: string;
  reference_range: string;
  status: MarkerStatus;
  confirmed?: boolean;
  created_at?: string;
}

export interface FavoriteMeal {
  id: number;
  title: string;
  meal_type: MealType;
  items: RecognitionItem[];
  uses_count: number;
  updated_at: string;
}

export interface CycleLogRecord {
  date: string;
  phase: CyclePhase;
  symptoms: string;
  notes: string;
}

export interface WorkoutSession {
  id?: string;
  key: string;
  title: string;
  kind: WorkoutKind;
  duration_min: number;
  notes: string;
  exercise_id?: string | null;
  steps_hint?: string | null;
  venue?: TrainingVenue | null;
  breathing_plan?: {
    inhale_sec: number;
    hold_sec: number;
    exhale_sec: number;
    cycles: number;
    total_sec: number;
  } | null;
}

export interface WorkoutCheckRecord {
  week_start: string;
  day_index: number;
  item_id: string;
  done: boolean;
  updated_at: string;
}

export interface WorkoutDayPlan {
  date: string;
  weekday: string;
  focus: string;
  coach_note?: string | null;
  is_rest?: boolean;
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
  checks?: WorkoutCheckRecord[];
  today_adaptation?: string | null;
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
  protein_threshold_pct: number;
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
  cached?: boolean;
  disabled?: boolean;
  updated_at?: string;
}

export const MEAL_TYPES: MealType[] = ["breakfast", "second_breakfast", "lunch", "dinner", "snack"];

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
  { key: "first_workout", title: "Первый шаг", hint: "Отметил первую тренировку или прогулку" },
  { key: "streak_3", title: "Три дня рядом", hint: "Три дня подряд с записью еды" },
  { key: "streak_7", title: "Неделя в ритме", hint: "Семь дней подряд с записью еды" },
  { key: "protein_day", title: "Белок на месте", hint: "Набрал от 85% цели по белку" },
  { key: "steps_goal", title: "Шаги сделаны", hint: "Дошёл до нижней цели шагов" },
];
