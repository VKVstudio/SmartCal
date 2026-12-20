import { addDaysIso } from "./nutrition";
import { BADGE_CATALOG, type BadgeRecord, type DailyMission, type HabitsResponse } from "./types";

export const PROTEIN_STREAK_THRESHOLD = 0.85;

export interface HabitDayInput {
  date: string;
  meals: number;
  protein_g: number;
  protein_target: number;
  steps: number | null;
  steps_goal_min: number;
  workout_done: boolean;
  checkin_done: boolean;
}

export function streakFrom(datesWithHit: Set<string>, today: string): number {
  let streak = 0;
  let cursor = today;
  if (!datesWithHit.has(today)) {
    cursor = addDaysIso(today, -1);
  }
  while (datesWithHit.has(cursor)) {
    streak += 1;
    cursor = addDaysIso(cursor, -1);
    if (streak > 400) break;
  }
  return streak;
}

/** Transparent protein threshold: >= 85% of daily target counts so a 3g gap never resets a streak. */
export function proteinHit(protein: number, target: number): boolean {
  if (target <= 0) return protein > 0;
  return protein >= target * PROTEIN_STREAK_THRESHOLD;
}

export function activityHit(day: HabitDayInput): boolean {
  if (day.workout_done) return true;
  if (day.steps != null && day.steps >= day.steps_goal_min) return true;
  return false;
}

export function computeHabits(
  today: string,
  days: HabitDayInput[],
  earned: Array<{ badge_key: string; earned_at: string }>,
): HabitsResponse {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const todayDay = byDate.get(today) ?? {
    date: today,
    meals: 0,
    protein_g: 0,
    protein_target: 0,
    steps: null,
    steps_goal_min: 10000,
    workout_done: false,
    checkin_done: false,
  };

  const loggingDates = new Set(days.filter((d) => d.meals > 0).map((d) => d.date));
  const proteinDates = new Set(days.filter((d) => proteinHit(d.protein_g, d.protein_target)).map((d) => d.date));
  const activityDates = new Set(days.filter((d) => activityHit(d)).map((d) => d.date));

  const logging_streak = streakFrom(loggingDates, today);
  const protein_streak = streakFrom(proteinDates, today);
  const activity_streak = streakFrom(activityDates, today);

  const ring = {
    meals: todayDay.meals > 0,
    protein: proteinHit(todayDay.protein_g, todayDay.protein_target),
    activity: activityHit(todayDay),
    checkin: todayDay.checkin_done,
    workout: todayDay.workout_done,
  };

  const thresholdPct = Math.round(PROTEIN_STREAK_THRESHOLD * 100);
  const missions: DailyMission[] = [
    { key: "log_meal", title: "Записать хотя бы один приём пищи", done: ring.meals },
    { key: "checkin", title: "Отметить самочувствие за 5 секунд", done: ring.checkin },
    { key: "protein", title: `Набрать от ${thresholdPct}% цели по белку`, done: ring.protein },
    { key: "move", title: "Выполнить шаги или тренировку", done: ring.activity },
  ];

  const earnedMap = new Map(earned.map((b) => [b.badge_key, b.earned_at]));
  const badges: BadgeRecord[] = BADGE_CATALOG.map((badge) => ({
    ...badge,
    earned: earnedMap.has(badge.key),
    earned_at: earnedMap.get(badge.key) ?? null,
  }));

  return {
    date: today,
    logging_streak,
    protein_streak,
    activity_streak,
    checkin_done: ring.checkin,
    protein_threshold_pct: thresholdPct,
    ring,
    missions,
    badges,
    cheer: cheerFor(ring, logging_streak),
  };
}

export function newlyEarnedBadges(input: {
  mealsTotal: number;
  photoMeals: number;
  checkins: number;
  workoutsDone: number;
  loggingStreak: number;
  proteinHitEver: boolean;
  stepsHitEver: boolean;
  already: Set<string>;
}): string[] {
  const next: string[] = [];
  const maybe = (key: string, ok: boolean) => {
    if (ok && !input.already.has(key)) next.push(key);
  };
  maybe("first_meal", input.mealsTotal > 0);
  maybe("first_photo", input.photoMeals > 0);
  maybe("first_checkin", input.checkins > 0);
  maybe("first_workout", input.workoutsDone > 0);
  maybe("streak_3", input.loggingStreak >= 3);
  maybe("streak_7", input.loggingStreak >= 7);
  maybe("protein_day", input.proteinHitEver);
  maybe("steps_goal", input.stepsHitEver);
  return next;
}

function cheerFor(ring: HabitsResponse["ring"], streak: number): string {
  const done = [ring.meals, ring.protein, ring.activity, ring.checkin].filter(Boolean).length;
  if (done === 4) return "Отличный день — все четыре шага собраны.";
  if (streak >= 3) return `Серия ${streak} дн. Спокойный и устойчивый ритм.`;
  if (!ring.meals) return "Отметь первый приём пищи — фото, голосом или текстом.";
  if (!ring.checkin) return "Загляни в чек-ин — это займёт пару секунд.";
  return "Хороший темп без лишнего давления.";
}
