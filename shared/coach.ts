import { addDaysIso } from "./nutrition";
import { analyzeMedicalProfile, formatMedicalGuidanceForPrompt, type MedicalGuidance } from "./medical-rules";
import { extractJsonObject } from "./recognition";
import { sanitizeRussianText } from "./sanitize";
import type {
  Equipment,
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
  stepsGoalMax: number;
  holidayMode: boolean;
  profile: HealthProfile;
  checkin: HealthCheckin | null;
  recentFoods: string[];
  loggedDays: number;
  cyclePhaseLabel?: string;
  medicalFlags?: string;
  medicalGuidance?: MedicalGuidance;
}

export function normalizeEquipment(eq: Equipment): "walking_only" | "home_bodyweight" | "home_gear" | "gym" {
  if (eq === "walking_only") return "walking_only";
  if (eq === "home_gear") return "home_gear";
  if (eq === "gym") return "gym";
  return "home_bodyweight";
}

export function equipmentRuLabel(eq: Equipment): string {
  switch (normalizeEquipment(eq)) {
    case "walking_only":
      return "только ходьба";
    case "home_bodyweight":
      return "ходьба и свой вес дома";
    case "home_gear":
      return "домашний инвентарь";
    case "gym":
      return "тренажёрный зал";
  }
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
  return {
    key,
    title: sanitizeRussianText(title),
    kind,
    duration_min,
    notes: sanitizeRussianText(notes),
  };
}

export function needsRecovery(ctx: Pick<CoachContext, "checkin" | "loggedDays" | "avgKcal" | "kcalTarget">): boolean {
  const c = ctx.checkin;
  if (c) {
    if (c.energy <= 2) return true;
    if (c.sleep_hours != null && c.sleep_hours < 6) return true;
    if (c.sleep_quality != null && c.sleep_quality <= 2) return true;
    if (c.soreness != null && c.soreness >= 4) return true;
  }
  return false;
}

export function steepDeficit(ctx: Pick<CoachContext, "loggedDays" | "avgKcal" | "kcalTarget">): boolean {
  // Require at least 3 realistic logged days before flagging steep deficit
  if (ctx.loggedDays < 3 || ctx.avgKcal <= 0 || ctx.kcalTarget <= 0) return false;
  return ctx.avgKcal < ctx.kcalTarget * 0.72;
}

/**
 * Dynamic daily adaptation banner computed ONLY from today's check-in.
 * Never baked permanently into weekday cards.
 */
export function buildTodayAdaptation(checkin: HealthCheckin | null, stepsGoalMin: number): string | null {
  if (!checkin) return null;
  const reasons: string[] = [];
  if (checkin.sleep_hours != null && checkin.sleep_hours < 6) {
    reasons.push(`сон ${checkin.sleep_hours} ч`);
  }
  if (checkin.sleep_quality != null && checkin.sleep_quality <= 2) {
    reasons.push(`качество сна ${checkin.sleep_quality}/5`);
  }
  if (checkin.energy <= 2) {
    reasons.push(`энергия ${checkin.energy}/5`);
  }
  if (checkin.soreness != null && checkin.soreness >= 4) {
    reasons.push(`усталость мышц ${checkin.soreness}/5`);
  }
  if (reasons.length) {
    const gentleSteps = Math.max(4000, Math.round((stepsGoalMin * 0.65) / 500) * 500);
    return `Адаптация на сегодня (${reasons.join(", ")}): лучше снизить темп на 25–30%, сделать спокойную прогулку от ${gentleSteps.toLocaleString("ru-RU")} шагов и лёгкую растяжку.`;
  }
  if (checkin.energy >= 4 && (checkin.sleep_hours == null || checkin.sleep_hours >= 7)) {
    return "Адаптация на сегодня: силы и сон хорошие — можно идти по основному плану.";
  }
  return null;
}

export function demoWorkoutPlan(ctx: CoachContext): WorkoutPlanPayload {
  const eq = normalizeEquipment(ctx.profile.equipment);
  const walkingOnly = eq === "walking_only";
  const med = ctx.medicalGuidance ?? analyzeMedicalProfile(ctx.profile.medical_conditions, ctx.profile.medical_notes, ctx.medicalFlags || "");
  const constraintsText = `${ctx.profile.injuries} ${ctx.profile.constraints_notes} ${ctx.medicalFlags || ""}`;
  const kneeOrBack = med.flags.protectJoints || /колен|спин|поясниц|грыж|протруз|сустав|артроз/i.test(constraintsText);
  const gentleMedical =
    med.flags.noOverheating ||
    med.flags.noValsalva ||
    /гипертон|давлен|сердц|аритм|анем|ферритин|астм|диабет|варикоз|головокруж/i.test(constraintsText);
  const gentle = gentleMedical || ctx.profile.preferred_pace === "gentle" || ctx.profile.fitness_level === "beginner";
  const walkMin = gentleMedical ? 30 : gentle ? 35 : 45;
  const pauseNote = med.flags.postMealPause ? " Пауза после еды ≥1,5–2 ч." : "";
  const coolNote = med.flags.noOverheating ? " В прохладном темпе, с водой и паузами отдыха, без перегрева." : "";
  const stepsMin = ctx.stepsGoalMin;
  const stepsMax = ctx.stepsGoalMax;
  const stepsLabel = `${stepsMin.toLocaleString("ru-RU")}–${stepsMax.toLocaleString("ru-RU")} шагов`;
  const midSteps = Math.min(stepsMax, Math.max(stepsMin, Math.round(((stepsMin + stepsMax) / 2) / 500) * 500));
  const recoveryMode = steepDeficit(ctx);

  const days: WorkoutDayPlan[] = [];
  for (let i = 0; i < 7; i++) {
    const date = addDaysIso(ctx.weekStart, i);
    const weekday = weekdayLabel(date);

    if (walkingOnly) {
      const titles = [
        `Спокойная прогулка ${walkMin} мин`,
        `Прогулка в ровном темпе ${walkMin + 5} мин`,
        `Два выхода по ${Math.round(walkMin / 2)} мин`,
        `Лёгкая ходьба и растяжка голеностопа`,
        `Бодрая прогулка ${walkMin + 10} мин`,
        `Длинная прогулка по парку`,
        `Восстановительная прогулка`,
      ];
      const focusList = ["Ритм шагов", "Ровный темп", "Два выхода", "Восстановление", "Активный день", "Свободный маршрут", "Лёгкий день"];
      const notesList = [
        `Ориентир: ${stepsLabel} за день. Разговорный темп.`,
        `Постарайся дойти до ${midSteps.toLocaleString("ru-RU")} шагов. Без спешки.`,
        `Разбей шаги на утро и вечер, ориентир: ${stepsLabel}.`,
        `Спокойный день: нижняя граница ${stepsMin.toLocaleString("ru-RU")} шагов и мягкая разминка плеч.`,
        `Ускорься на 10 минут в середине прогулки, цель: ${stepsLabel}.`,
        `Выбери новый маршрут в удобное время, ориентир: ${stepsLabel}.`,
        `Прогулка в спокойном темпе без давления на время.`,
      ];
      days.push({
        date,
        weekday,
        focus: focusList[i],
        sessions: [
          session(
            i === 3 || i === 6 ? "recover-walk" : "walk",
            titles[i],
            i === 6 ? "recovery" : "walk",
            i === 5 ? walkMin + 15 : walkMin + (i % 2) * 5,
            notesList[i],
          ),
        ],
      });
      continue;
    }

    if (recoveryMode && (i === 0 || i === 3)) {
      days.push({
        date,
        weekday,
        focus: "Восстановление",
        sessions: [
          session("recover", "Спокойная прогулка и мягкая растяжка", "recovery", 25, `Цель шагов: от ${stepsMin.toLocaleString("ru-RU")}. Бережём силы при сниженной калорийности.`),
        ],
      });
      continue;
    }

    if (i === 1 || i === 4) {
      const strengthTitle =
        eq === "gym"
          ? i === 1
            ? "Зал: ноги и спина (базовые тренажёры)"
            : "Зал: грудь, плечи и мышцы кора"
          : eq === "home_gear"
            ? i === 1
              ? "Сила с гантелями и резинкой: низ тела"
              : "Сила с гантелями и резинкой: верх и кор"
            : med.flags.noValsalva || med.flags.protectJoints
              ? i === 1
                ? "Стабилизация и верх тела: отжимания от стены, тяга полотенца, лёгкий баланс"
                : "Спокойная опора и осанка: ягодичный мост без задержки дыхания, сведение лопаток, баланс на одной ноге"
              : i === 1
                ? "Круг со своим весом: присед к стулу, отжимания от стены, планка"
                : "Круг со своим весом: выпады на месте, ягодичный мост, тяга полотенца";
      days.push({
        date,
        weekday,
        focus: eq === "gym" ? "Силовая в зале" : med.flags.noValsalva || med.flags.protectJoints ? "Мягкая стабилизация" : "Сила дома",
        sessions: [
          session("walk", `Прогулка ${walkMin} мин`, "walk", walkMin, `Ориентир дня: ${stepsLabel}.${pauseNote}${coolNote}`),
          session(
            "strength",
            strengthTitle,
            "strength",
            gentle ? 20 : 30,
            (med.flags.noValsalva
              ? "Ровный выдох на усилии, без задержки дыхания и натуживания, в обострении — только прогулка."
              : gentleMedical
                ? "Спокойный пульс, без задержки дыхания и натуживания, ориентир на самочувствие."
                : kneeOrBack
                  ? "Без прыжков, плавная амплитуда, суставы и спина в приоритете."
                  : "2–3 спокойных подхода, следи за дыханием.") + coolNote,
          ),
        ],
      });
      continue;
    }

    if (i === 3) {
      days.push({
        date,
        weekday,
        focus: "Подвижность",
        sessions: [
          session("mobility", "Разминка суставов и растяжка", "mobility", 15, "Шея, плечи, грудной отдел и таз — после рабочего дня."),
          session("walk", `Прогулка ${walkMin} мин`, "walk", walkMin, `Спокойный ориентир: от ${stepsMin.toLocaleString("ru-RU")} шагов.`),
        ],
      });
      continue;
    }

    days.push({
      date,
      weekday,
      focus: i === 6 ? "Лёгкий день" : "Шаги",
      sessions: [
        session(
          "walk",
          i === 6 ? "Прогулка в спокойном темпе" : `Прогулка ${walkMin + (i % 2) * 5} мин`,
          i === 6 ? "recovery" : "walk",
          i === 6 ? 30 : walkMin + (i % 2) * 5,
          `Ориентир: ${stepsLabel}. Можно разбить на две части.`,
        ),
      ],
    });
  }

  const title = walkingOnly
    ? "Неделя ходьбы и шагов"
    : recoveryMode
      ? "Щадящая неделя движения"
      : "Сбалансированная неделя движения";

  const summary = walkingOnly
    ? `План только на ходьбу — без силовых кругов и зала. Ориентир: ${stepsLabel} в день.`
    : `Формат: ${equipmentRuLabel(ctx.profile.equipment)}. Ориентир шагов: ${stepsLabel}. Дневная адаптация по сну и самочувствию показывается отдельно в блоке дня.`;

  return { week_start: ctx.weekStart, title, summary, days };
}

export function enforcePlanConstraints(plan: WorkoutPlanPayload, ctx: CoachContext): WorkoutPlanPayload {
  const walkingOnly = normalizeEquipment(ctx.profile.equipment) === "walking_only";
  const med = ctx.medicalGuidance ?? analyzeMedicalProfile(ctx.profile.medical_conditions, ctx.profile.medical_notes, ctx.medicalFlags || "");
  const days = plan.days.map((day) => {
    let sessions = day.sessions.map((s) => ({
      ...s,
      title: sanitizeRussianText(s.title),
      notes: sanitizeRussianText(s.notes),
    }));
    // Hard safety filter: never allow strength/cardio/gym circles when walking_only is selected
    let stripped = false;
    if (walkingOnly) {
      const filtered = sessions.filter(
        (s) =>
          s.kind !== "strength" &&
          s.kind !== "cardio" &&
          !/силов|круг|гантел|штанга|отжиман|присед|выпад|планк|тренаж|пресс|берпи|бёрпи|скакалк|подтягиван|бег|прыжк|зал|кроссфит|табат/i.test(
            `${s.title} ${s.notes}`,
          ),
      );
      stripped = filtered.length < sessions.length;
      sessions = filtered;
    }

    // Hard deterministic medical safety post-filter (never trusts compact LLM output blindly)
    if (med.flags.noValsalva) {
      sessions = sessions.map((s) => {
        if (/присед|станов|штанга|пресс|скручиван|планк|вело|выпад|тяж[её]л\p{L}*\s+вес|натуж/iu.test(`${s.title} ${s.notes}`)) {
          stripped = true;
          return session(
            s.key,
            "Спокойная прогулка и лёгкая разминка верха тела",
            "walk",
            Math.min(35, Math.max(20, s.duration_min)),
            "Заменено ради безопасности: без натуживания, задержки дыхания, приседаний с весом и нагрузки на пресс.",
          );
        }
        return s;
      });
    }

    if (med.flags.noOverheating) {
      sessions = sessions.map((s) => {
        if (/виит|hiit|табат|интервал|спринт|бег|до отказа|берпи|бёрпи|скакалк/iu.test(`${s.title} ${s.notes}`)) {
          stripped = true;
          return session(
            s.key,
            "Прогулка в прохладном темпе и упражнения на баланс",
            "walk",
            Math.min(30, Math.max(15, s.duration_min)),
            "Заменено ради безопасности: короткие блоки с паузами отдыха и водой, строго без перегрева.",
          );
        }
        return s;
      });
    }

    if (med.flags.protectJoints) {
      sessions = sessions.map((s) => {
        if (/прыжк|берпи|бёрпи|скакалк|бег|глубок\p{L}*\s+растяж|шпагат|баллист|выпад/iu.test(`${s.title} ${s.notes}`)) {
          stripped = true;
          return session(
            s.key,
            "Спокойная стабилизация суставов и ходьба",
            "mobility",
            Math.min(30, Math.max(15, s.duration_min)),
            "Заменено ради безопасности: контролируемая средняя амплитуда без прыжков и переразгибания суставов.",
          );
        }
        return s;
      });
    }

    if (med.flags.postMealPause) {
      sessions = sessions.map((s) => {
        if (s.kind === "mobility" && !/после еды/i.test(s.notes)) {
          return { ...s, notes: `${s.notes ? `${s.notes} ` : ""}Пауза после еды ≥1,5–2 ч.`.trim() };
        }
        return s;
      });
    }

    if (!sessions.length) {
      sessions = [
        session(
          "walk",
          "Прогулка в ровном темпе",
          "walk",
          30,
          `Ориентир: ${ctx.stepsGoalMin.toLocaleString("ru-RU")}–${ctx.stepsGoalMax.toLocaleString("ru-RU")} шагов.`,
        ),
      ];
    }

    const cleanFocus = stripped ? "Щадящее движение" : sanitizeRussianText(day.focus || "Шаги");
    return {
      ...day,
      weekday: sanitizeRussianText(day.weekday || weekdayLabel(day.date)),
      focus: cleanFocus,
      sessions,
    };
  });

  return {
    week_start: plan.week_start,
    title: sanitizeRussianText(plan.title || "План на неделю"),
    summary: sanitizeRussianText(plan.summary || ""),
    days,
  };
}

export function parseWorkoutPlan(raw: unknown, weekStart: string, ctx?: CoachContext): WorkoutPlanPayload {
  const data = typeof raw === "string" ? extractJsonObject(raw) : raw;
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
        title: sanitizeRussianText(String(item.title || "Прогулка")),
        kind: ["walk", "strength", "mobility", "recovery", "cardio"].includes(kind) ? kind : "walk",
        duration_min: Math.max(5, Number(item.duration_min) || 25),
        notes: sanitizeRussianText(String(item.notes || "")),
      };
    });
    return {
      date,
      weekday: sanitizeRussianText(String(row.weekday || weekdayLabel(date))),
      focus: sanitizeRussianText(String(row.focus || "Шаги")),
      sessions: sessions.length ? sessions : [session("walk", "Прогулка 30 мин", "walk", 30, "")],
    };
  });
  while (days.length < 7) {
    const date = addDaysIso(weekStart, days.length);
    days.push({
      date,
      weekday: weekdayLabel(date),
      focus: "Шаги",
      sessions: [session("walk", "Прогулка 30 мин", "walk", 30, "")],
    });
  }
  const parsed: WorkoutPlanPayload = {
    week_start: weekStart,
    title: sanitizeRussianText(String(obj.title || "План на неделю")),
    summary: sanitizeRussianText(String(obj.summary || "")),
    days,
  };
  return ctx ? enforcePlanConstraints(parsed, ctx) : parsed;
}

export function demoCoachAdvice(
  ctx: CoachContext & {
    remainingKcal: number;
    remainingProtein: number;
    remainingFat: number;
    remainingCarbs: number;
    eatenList?: string;
    allergies?: string;
  },
): string {
  const name = ctx.displayName || "друг";
  const med = ctx.medicalGuidance ?? analyzeMedicalProfile(ctx.profile.medical_conditions, ctx.profile.medical_notes, ctx.medicalFlags || "");
  const alreadyHasEggs = /яйц|омлет|яичниц/i.test(ctx.eatenList || "");
  const allergyDairy = med.flags.avoidHighFodmapDairy || med.flags.gentleGi || /молок|лактоз|творог/i.test(ctx.allergies || "");

  if (needsRecovery(ctx)) {
    return `${name}, сегодня лучше бережно: сон или энергия просят спокойного темпа. Подойдут тёплый ужин без спешки и короткая прогулка.`;
  }
  if (ctx.holidayMode) {
    return `Включён режим поддержки. Спокойно записывай еду без ограничений и держись комфортного шага на день.`;
  }
  if (ctx.remainingProtein > 20) {
    const idea = allergyDairy
      ? alreadyHasEggs
        ? "индейка, куриная грудка или белая рыба на пару"
        : "варёные яйца, индейка или белая рыба на пару"
      : alreadyHasEggs
        ? "творог, греческий йогурт или куриная грудка"
        : "творог, яйца или запечённая курица";
    const gentleNote = med.flags.gentleGi ? " Лучше небольшой тёплой порцией без острого и жареного." : "";
    return `До цели по белку осталось около ${Math.round(ctx.remainingProtein)} г (ещё ${Math.max(0, Math.round(ctx.remainingKcal))} ккал и ${Math.max(0, Math.round(ctx.remainingFat))} г жиров). Хорошо подойдут ${idea}.${gentleNote}`;
  }
  if (ctx.remainingKcal > 220) {
    const garnish = med.flags.gentleGi ? "тушёные овощи (кабачок, морковь) с рисом или овсянкой" : "лёгкий гарнир с овощами или фрукт";
    return `По белку почти порядок, осталось около ${Math.round(ctx.remainingKcal)} ккал (жиры ${Math.max(0, Math.round(ctx.remainingFat))} г, углеводы ${Math.max(0, Math.round(ctx.remainingCarbs))} г). Подойдёт ${garnish}.`;
  }
  if (ctx.remainingKcal < -100) {
    return `Сегодня получилось чуть выше цели (${Math.round(ctx.avgKcal)} ккал) — это нормально, просто продолжай в своём спокойном ритме.`;
  }
  return `Баланс дня собран: ${Math.round(ctx.avgKcal)} ккал съедено, цель ${ctx.stepsGoalMin.toLocaleString("ru-RU")}–${ctx.stepsGoalMax.toLocaleString("ru-RU")} шагов. Отличный ритм!`;
}

export const PLAN_SYSTEM_PROMPT = `Ты — внимательный тренер SmartCal. Составь недельный план движения на 7 дней в строгом JSON.

Жёсткие правила:
1. Пиши СТРОГО на чистом русском языке. Запрещены любые английские слова (никаких gentle, Mobility, longer loop, leisure, workout).
2. Отвечай ТОЛЬКО валидным JSON без markdown.
3. НЕ вписывай сегодняшние данные сна, энергии, настроения или крепатуры внутрь карточек дней недели (адаптация на сегодня показывается отдельно).
4. Строго соблюдай выбранный инвентарь:
   - Если «только ходьба» — НИКАКИХ силовых кругов, отжиманий, приседаний и зала, только прогулки и лёгкая растяжка.
   - Если «свой вес дома» — только упражнения без инвентаря и ходьба.
5. Используй цели шагов ТОЧНО из полей «Шаги от / до» профиля. Не выдумывай другие цифры.
6. Не пиши расплывчатых ссылок вроде «повтор вчерашнего круга» — всегда явно называй упражнения дня.
7. Строго учитывай травмы, ограничения, заболевания, состояния и медпоказатели из профиля: при проблемах с коленями, спиной или суставами исключи прыжки и ударную нагрузку; при гипертонии, проблемах с сердцем, анемии/низком ферритине, диабете, варикозе или обострениях снижай интенсивность, избегай задержек дыхания, натуживания и высокоинтенсивных интервалов. Не ставь диагнозы и не назначай лечение.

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
  const med = ctx.medicalGuidance ?? analyzeMedicalProfile(ctx.profile.medical_conditions, ctx.profile.medical_notes, ctx.medicalFlags || "");
  const medBlock = formatMedicalGuidanceForPrompt(med, "workout");
  return `Имя: ${ctx.displayName}
Неделя с: ${ctx.weekStart}
Цели: ${Math.round(ctx.kcalTarget)} ккал, белок ${Math.round(ctx.proteinTarget)} г, шаги строго ${ctx.stepsGoalMin}–${ctx.stepsGoalMax}
Среднее за реальные дни (${ctx.loggedDays} дн.): ${Math.round(ctx.avgKcal)} ккал, белок ${Math.round(ctx.avgProtein)} г, шаги ${ctx.avgSteps != null ? Math.round(ctx.avgSteps) : "пока нет"}
Тренд веса (кг, минус = снижение): ${ctx.weightTrendKg ?? "мало данных"}
Режим поддержки/праздников: ${ctx.holidayMode ? "да" : "нет"}
Подготовка: ${ctx.profile.fitness_level === "advanced" ? "опытный" : ctx.profile.fitness_level === "intermediate" ? "средний" : "новичок"}
Инвентарь: ${equipmentRuLabel(ctx.profile.equipment)}
Темп: ${ctx.profile.preferred_pace === "steady" ? "ровный" : ctx.profile.preferred_pace === "moderate" ? "умеренный" : "мягкий"}
Ограничения и травмы: ${ctx.profile.injuries || "нет"}; ${ctx.profile.constraints_notes || ""}
Заболевания, состояния и медпоказатели (строго учитывать при подборе нагрузки): ${ctx.medicalFlags || "не указаны"}
${medBlock ? `\n${medBlock}` : ""}
${ctx.cyclePhaseLabel ? `Контекст цикла: ${ctx.cyclePhaseLabel}` : ""}`.trim();
}
