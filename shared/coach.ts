import { addDaysIso } from "./nutrition";
import type {
  HealthCheckin,
  HealthProfile,
  WorkoutDayPlan,
  WorkoutKind,
  WorkoutPlanPayload,
  WorkoutSession,
} from "./types";

const WEEKDAYS = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];

export interface CoachContext {
  displayName: string;
  weekStart: string;
  kcalTarget: number;
  proteinTarget: number;
  avgKcal: number;
  avgProtein: number;
  weightTrendKg: number | null;
  avgSteps: number | null;
  stepsGoalMin: number;
  holidayMode: boolean;
  profile: HealthProfile;
  checkin: HealthCheckin | null;
  recentFoods: string[];
  loggedDays: number;
}

export function weekdayLabel(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

export function mondayOf(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  return addDaysIso(date, diff);
}

function session(key: string, title: string, kind: WorkoutKind, duration_min: number, notes: string): WorkoutSession {
  return { key, title, kind, duration_min, notes };
}

export function needsRecovery(ctx: CoachContext): boolean {
  const c = ctx.checkin;
  if (!c) return false;
  if (c.energy <= 2) return true;
  if (c.sleep_hours != null && c.sleep_hours < 6) return true;
  if (c.sleep_quality != null && c.sleep_quality <= 2) return true;
  if (c.soreness != null && c.soreness >= 4) return true;
  return false;
}

export function steepDeficit(ctx: CoachContext): boolean {
  if (ctx.loggedDays < 3 || ctx.avgKcal <= 0) return false;
  return ctx.avgKcal < ctx.kcalTarget * 0.75;
}

export function demoWorkoutPlan(ctx: CoachContext): WorkoutPlanPayload {
  const recovery = needsRecovery(ctx) || steepDeficit(ctx);
  const walkingOnly = ctx.profile.equipment === "walking_only";
  const gentle = ctx.profile.preferred_pace === "gentle" || ctx.profile.fitness_level === "beginner";
  const kneeOrBack = /колен|спин|поясниц/i.test(`${ctx.profile.injuries} ${ctx.profile.constraints_notes}`);
  const walkMin = gentle ? 30 : 40;
  const stepsHint = Math.max(ctx.stepsGoalMin, 8000);

  const days: WorkoutDayPlan[] = [];
  for (let i = 0; i < 7; i++) {
    const date = addDaysIso(ctx.weekStart, i);
    const weekday = weekdayLabel(date);
    if (recovery && (i === 0 || i === 3)) {
      days.push({
        date,
        weekday,
        focus: "Восстановление",
        sessions: [
          session("recover", "Спокойная прогулка и растяжка", "recovery", 20, "Сегодня без героизма: сон или силы просят паузу."),
        ],
      });
      continue;
    }
    if (i === 6) {
      days.push({
        date,
        weekday,
        focus: "Лёгкий день",
        sessions: [session("easy-walk", "Прогулка в своём темпе", "walk", 25, `Ориентир около ${stepsHint} шагов, без давления.`)],
      });
      continue;
    }
    if (!walkingOnly && !kneeOrBack && (i === 1 || i === 4)) {
      days.push({
        date,
        weekday,
        focus: "Сила дома",
        sessions: [
          session("walk", `Прогулка ${walkMin} мин`, "walk", walkMin, "Разговорный темп, можно надиктовать еду после."),
          session(
            "strength",
            gentle ? "Мягкая сила: стул, стена, кор" : "Силовая дома: присед к стулу, отжимания, тяга",
            "strength",
            gentle ? 18 : 25,
            kneeOrBack ? "Без прыжков, колени и спина в приоритете." : "Дыши ровно, техника важнее количества.",
          ),
        ],
      });
      continue;
    }
    days.push({
      date,
      weekday,
      focus: "Шаги",
      sessions: [
        session(
          "walk",
          kneeOrBack ? `Щадящая ходьба ${walkMin} мин` : `Прогулка ${walkMin + (i % 2) * 5} мин`,
          "walk",
          walkMin + (i % 2) * 5,
          walkingOnly ? "Только ходьба — этого достаточно для плана." : "Можно разбить на два коротких выхода.",
        ),
      ],
    });
  }

  const title = recovery ? "Неделя восстановления" : "Неделя спокойного движения";
  const summary = recovery
    ? "Сон или энергия сейчас важнее объёма. План мягкий: короткие прогулки и дни восстановления."
    : walkingOnly
      ? "Опора на ходьбу и шаги. Без зала, без стыда, с понятным ритмом."
      : "Ходьба плюс две короткие домашние силовые. План подстраивается под еду и самочувствие.";

  return { week_start: ctx.weekStart, title, summary, days };
}

export function parseWorkoutPlan(raw: unknown, weekStart: string): WorkoutPlanPayload {
  const data = typeof raw === "string" ? JSON.parse(raw) : raw;
  if (!data || typeof data !== "object") throw new Error("invalid_plan");
  const obj = data as Record<string, unknown>;
  const daysRaw = Array.isArray(obj.days) ? obj.days : [];
  const days: WorkoutDayPlan[] = daysRaw.slice(0, 7).map((day, index) => {
    const row = (day ?? {}) as Record<string, unknown>;
    const date = typeof row.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(row.date) ? row.date : addDaysIso(weekStart, index);
    const sessionsRaw = Array.isArray(row.sessions) ? row.sessions : [];
    const sessions: WorkoutSession[] = sessionsRaw.map((s, sIndex) => {
      const item = (s ?? {}) as Record<string, unknown>;
      const kind = String(item.kind || "walk") as WorkoutKind;
      return {
        key: String(item.key || `s${sIndex + 1}`),
        title: String(item.title || "Сессия"),
        kind: ["walk", "strength", "mobility", "recovery", "cardio"].includes(kind) ? kind : "walk",
        duration_min: Math.max(5, Number(item.duration_min) || 20),
        notes: String(item.notes || ""),
      };
    });
    return {
      date,
      weekday: String(row.weekday || weekdayLabel(date)),
      focus: String(row.focus || "День"),
      sessions: sessions.length ? sessions : [session("walk", "Прогулка 25 мин", "walk", 25, "")],
    };
  });
  while (days.length < 7) {
    const date = addDaysIso(weekStart, days.length);
    days.push({
      date,
      weekday: weekdayLabel(date),
      focus: "Шаги",
      sessions: [session("walk", "Прогулка 25 мин", "walk", 25, "")],
    });
  }
  return {
    week_start: weekStart,
    title: String(obj.title || "План на неделю"),
    summary: String(obj.summary || ""),
    days,
  };
}

export function demoCoachAdvice(ctx: CoachContext & { remainingKcal: number; remainingProtein: number }): string {
  const name = ctx.displayName || "друг";
  if (needsRecovery(ctx)) {
    return `${name}, сегодня лучше мягко. Если мало спал или нет сил — короткая прогулка уже победа, а еду всё равно запишем.`;
  }
  if (ctx.holidayMode) {
    return "Праздничный режим включён. Ешь спокойно, записывай всё, а план тренировок пусть будет лёгким.";
  }
  if (ctx.remainingProtein > 25) {
    return `До белка ещё около ${Math.round(ctx.remainingProtein)} г. Творог, яйца или курица — и можно спокойно закрывать день.`;
  }
  if (ctx.remainingKcal > 200) {
    return `Осталось примерно ${Math.round(ctx.remainingKcal)} ккал. Нормальный ужин без спешки — ты уже в процессе.`;
  }
  return "День почти собран. Если хочется пройтись — отлично, если нет — тоже нормально.";
}

export const PLAN_SYSTEM_PROMPT = `Ты — дружелюбный тренер SmartCal. Составь персональный план движения на 7 дней.
Отвечай ТОЛЬКО валидным JSON без markdown.
Тон тёплый, на «ты», без стыда и лекций.
Учитывай еду, дефицит калорий, вес, шаги, травмы, инвентарь и сегодняшний чек-ин.
Если мало сна, низкая энергия или слишком жёсткий дефицит — ставь дни восстановления.
Если доступна только ходьба — не предлагай зал.
Если болят колени или спина — без прыжков и ударной нагрузки.

Формат:
{
  "title": "string",
  "summary": "string",
  "days": [
    {
      "date": "YYYY-MM-DD",
      "weekday": "пн",
      "focus": "string",
      "sessions": [
        { "key": "walk", "title": "string", "kind": "walk|strength|mobility|recovery|cardio", "duration_min": 30, "notes": "string" }
      ]
    }
  ]
}`;

export function planUserPrompt(ctx: CoachContext): string {
  return `Имя: ${ctx.displayName}
Неделя с: ${ctx.weekStart}
Цели: ${ctx.kcalTarget} ккал, белок ${ctx.proteinTarget} г, шаги от ${ctx.stepsGoalMin}
Среднее за 7 дней: ${Math.round(ctx.avgKcal)} ккал, белок ${Math.round(ctx.avgProtein)} г, шаги ${ctx.avgSteps ?? "нет"}
Тренд веса (кг, минус = снижение): ${ctx.weightTrendKg ?? "мало данных"}
Праздничный режим: ${ctx.holidayMode ? "да" : "нет"}
Профиль: уровень ${ctx.profile.fitness_level}, инвентарь ${ctx.profile.equipment}, темп ${ctx.profile.preferred_pace}
Ограничения: ${ctx.profile.injuries || "нет"}; ${ctx.profile.constraints_notes || ""}
Медицина/питание: ${ctx.profile.medical_notes || "нет"}; ${ctx.profile.dietary_notes || "нет"}
Чек-ин сегодня: ${ctx.checkin ? `энергия ${ctx.checkin.energy}/5, настроение ${ctx.checkin.mood}/5, сон ${ctx.checkin.sleep_hours ?? "?"} ч, качество сна ${ctx.checkin.sleep_quality ?? "?"}, крепатура ${ctx.checkin.soreness ?? "?"}, заметки: ${ctx.checkin.notes}` : "ещё не было"}
Недавняя еда: ${ctx.recentFoods.join(", ") || "пока мало записей"}`;
}
