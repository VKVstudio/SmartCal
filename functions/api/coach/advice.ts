import { demoCoachAdvice, needsRecovery, type CoachContext } from "../../../shared/coach";
import { buildDayCoachPrompt } from "../../../shared/context";
import { computeCycleStatus } from "../../../shared/cycle";
import { suggestTopUps } from "../../../shared/foods";
import { analyzeMedicalProfile, formatMedicalGuidanceForPrompt } from "../../../shared/medical-rules";
import { addDaysIso, formatGoalTargetSummary, rollingAvg7 } from "../../../shared/nutrition";
import { ADVICE_SYSTEM_PROMPT } from "../../../shared/prompts";
import { sanitizeRussianText } from "../../../shared/sanitize";
import { isDemoAi } from "../../lib/env";
import { json, withUser } from "../../lib/handler";
import { readJson } from "../../lib/http";
import { completeText } from "../../lib/openrouter";
import { enforceAiRateLimit } from "../../lib/ratelimit";
import {
  getCheckin,
  getCoachCache,
  getCycleLog,
  getHealthProfile,
  getSettings,
  getSummary,
  getWorkoutPlan,
  historyRange,
  medicalFlagsSummary,
  recentFoodNames,
  saveCoachCache,
  userToday,
} from "../../lib/store";
import { sanitizeText } from "../../lib/validate";

const CYCLE_LABEL: Record<string, string> = {
  menstrual: "менструальная фаза (важно больше железа, воды и тепла)",
  follicular: "фолликулярная фаза (обычно больше энергии)",
  ovulation: "овуляция (высокая энергия)",
  luteal: "лютеиновая фаза (возможен повышенный аппетит и задержка воды — поддержи мягко)",
};

function shortHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export const onRequestPost = withUser(async ({ request, env, user }) => {
  const body = await readJson<{ question?: string; force?: boolean; date?: string }>(request).catch(
    (): { question?: string; force?: boolean; date?: string } => ({}),
  );
  const settings = await getSettings(env.DB, user.id);

  // Module disabled -> zero OpenRouter tokens spent
  if (!settings.module_coach) {
    return json({ text: "", demo: false, model: "disabled", disabled: true, cached: false });
  }

  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  const date = body.date && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : today;
  const force = Boolean(body.force);
  const question = sanitizeText(body.question, 240);

  const summary = await getSummary(env.DB, user.id, date);
  const checkin = await getCheckin(env.DB, user.id, date);
  const profile = await getHealthProfile(env.DB, user.id);
  const plan = settings.module_workouts ? await getWorkoutPlan(env.DB, user.id, date, today) : null;
  const todayDayIndex = plan?.days.findIndex((d) => d.date === date) ?? -1;
  const todayPlan = todayDayIndex >= 0 && plan ? plan.days[todayDayIndex] : undefined;
  const todayLogs = (plan?.logs || []).filter((l) => l.date === date);
  const doneKeys = new Set(todayLogs.filter((l) => l.completed).map((l) => l.session_key));
  const doneItemIds = new Set(
    (plan?.checks || []).filter((c) => c.day_index === todayDayIndex && c.done).map((c) => c.item_id),
  );
  const workoutToday = !settings.module_workouts
    ? "модуль тренировок выключен"
    : todayPlan
      ? todayPlan.is_rest || todayPlan.sessions.length === 0
        ? `${todayPlan.focus || "День полного отдыха"} (отдых и восстановление)`
        : `${todayPlan.focus}: ${todayPlan.sessions
            .map((s) => {
              const itemId = s.id || `d${todayDayIndex}-${s.key}`;
              const isDone = doneKeys.has(s.key) || doneItemIds.has(itemId);
              return `${s.title} (${isDone ? "сделано" : "в плане"})`;
            })
            .join(", ")}`
      : "план ещё не собран";
  const medicalFlagsRaw = settings.module_medical ? await medicalFlagsSummary(env.DB, user.id) : "";
  const injuriesText = profile.injuries || "";
  const condText = settings.module_medical ? profile.medical_conditions : "";
  const notesText = [settings.module_medical ? profile.medical_notes : "", injuriesText].filter(Boolean).join("\n");
  const medicalGuidance =
    settings.module_medical || injuriesText.trim()
      ? analyzeMedicalProfile(condText, notesText, medicalFlagsRaw, settings.health_state)
      : undefined;
  const medicalPromptBlock = formatMedicalGuidanceForPrompt(medicalGuidance, "advice");
  const medicalFlags = [medicalFlagsRaw, medicalPromptBlock].filter(Boolean).join("\n");
  const cycle = settings.module_cycle ? await getCycleLog(env.DB, user.id, date) : null;
  const autoCycle = settings.module_cycle
    ? computeCycleStatus(settings.cycle_last_start, settings.cycle_length, date)
    : null;
  const cycleNote = settings.cycle_hide_tips
    ? ""
    : autoCycle
      ? `день цикла ${autoCycle.day}/${autoCycle.cycleLength}, ${autoCycle.phaseLabel.toLowerCase()} фаза (${autoCycle.tip})`
      : cycle && CYCLE_LABEL[cycle.phase]
        ? CYCLE_LABEL[cycle.phase]
        : "";
  const metricsRow = await env.DB.prepare(
    "SELECT resting_hr, stress_score, sleep_minutes, sleep_quality FROM daily_metrics WHERE user_id = ? AND date = ?",
  )
    .bind(user.id, date)
    .first<{ resting_hr: number | null; stress_score: number | null; sleep_minutes: number | null; sleep_quality: number | null }>()
    .catch(() => null);
  const recoveryParts: string[] = [];
  if (metricsRow?.sleep_minutes != null) {
    const h = Math.floor(metricsRow.sleep_minutes / 60);
    const m = metricsRow.sleep_minutes % 60;
    recoveryParts.push(`сон ${h} ч ${m} мин${metricsRow.sleep_minutes < 360 ? " (недосып, лучше бережнее)" : ""}`);
  }
  if (metricsRow?.sleep_quality != null) recoveryParts.push(`качество сна ${metricsRow.sleep_quality}/5`);
  if (metricsRow?.resting_hr != null) recoveryParts.push(`пульс покоя ${metricsRow.resting_hr} уд/мин`);
  if (metricsRow?.stress_score != null) {
    recoveryParts.push(`стресс ${metricsRow.stress_score}/100${metricsRow.stress_score >= 65 ? " (высокий, снизить нагрузку)" : ""}`);
  }
  const recoveryMetrics = recoveryParts.join(", ");

  const mealTypeRu: Record<string, string> = {
    breakfast: "завтрак",
    lunch: "обед",
    dinner: "ужин",
    snack: "перекус",
  };
  const eatenList = summary.meals
    .map((m) => `${mealTypeRu[m.meal_type] || "приём"}: ${m.items.map((it) => `${it.name} ${Math.round(it.grams)} г`).join(", ")}`)
    .join("; ");

  const stateHash = shortHash(
    JSON.stringify([
      date,
      summary.targets,
      summary.eaten,
      summary.steps,
      summary.water_ml,
      checkin?.energy,
      checkin?.mood,
      checkin?.sleep_hours,
      checkin?.sleep_quality,
      checkin?.soreness,
      settings.holiday_mode,
      profile.allergies,
      profile.disliked_foods,
      profile.favorite_foods,
      profile.preferred_cuisines,
      profile.dietary_notes,
      profile.injuries,
      profile.constraints_notes,
      settings.health_state,
      settings.goal_mode,
      settings.target_weight_kg ?? null,
      settings.target_months ?? null,
      settings.goal_note ?? null,
      settings.training_venue,
      profile.equipment,
      profile.fitness_level,
      profile.preferred_pace,
      profile.training_focus,
      workoutToday,
      medicalFlags,
      medicalGuidance?.profiles.map((p) => `${p.id}:${p.flare ? 1 : 0}`).join(",") || "",
      cycleNote,
      question,
    ]),
  );

  // Return cached advice when not forced (never stick indefinitely on demo-fallback!)
  const cached = await getCoachCache(env.DB, user.id, date);
  const isFallbackCache = cached?.model === "demo-fallback";
  if (!force && cached && !isFallbackCache && (cached.state_hash === stateHash || (settings.coach_manual_only && !question))) {
    return json({
      text: sanitizeRussianText(cached.advice_text),
      demo: cached.model.startsWith("demo"),
      model: cached.model,
      cached: true,
      updated_at: cached.created_at,
    });
  }

  // If coach_manual_only is on and user did not click refresh, don't spend tokens automatically
  if (!force && settings.coach_manual_only && !question) {
    return json({
      text: "",
      demo: false,
      model: "manual-wait",
      cached: false,
    });
  }

  const ctx: CoachContext & {
    remainingKcal: number;
    remainingProtein: number;
    remainingFat: number;
    remainingCarbs: number;
    eatenList: string;
    allergies: string;
  } = {
    displayName: user.display_name,
    weekStart: date,
    kcalTarget: summary.targets.kcal,
    proteinTarget: summary.targets.protein_g,
    avgKcal: summary.eaten.kcal,
    avgProtein: summary.eaten.protein_g,
    weightTrendKg: null,
    avgSteps: summary.steps,
    stepsGoalMin: settings.steps_goal_min,
    stepsGoalMax: settings.steps_goal_max,
    holidayMode: settings.holiday_mode,
    profile,
    checkin,
    recentFoods: await recentFoodNames(env.DB, user.id),
    loggedDays: summary.meals.length ? 1 : 0,
    remainingKcal: summary.remaining.kcal,
    remainingProtein: summary.remaining.protein_g,
    remainingFat: summary.remaining.fat_g,
    remainingCarbs: summary.remaining.carbs_g,
    eatenList,
    allergies: profile.allergies,
    medicalFlags: medicalFlagsRaw,
    medicalGuidance,
  };

  if (isDemoAi(env)) {
    const text = sanitizeRussianText(demoCoachAdvice(ctx));
    await saveCoachCache(env.DB, user.id, date, stateHash, text, "demo-local");
    return json({ text, demo: true, model: "demo-local", cached: false });
  }

  await enforceAiRateLimit(env.DB, user.id, env);

  const bannedRecent = `${profile.allergies || ""} ${profile.disliked_foods || ""}`.toLowerCase();
  const safeRecentFoods = ctx.recentFoods.filter((name) => {
    const low = name.toLowerCase();
    return !bannedRecent
      .split(/[,;\n]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 3)
      .some((t) => low.includes(t));
  });

  try {
    const timeStr = new Intl.DateTimeFormat("ru-RU", {
      timeZone: settings.timezone || "Asia/Yerevan",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date());

    const eatenItems = summary.meals.flatMap((m) => m.items);
    const eatenGrams = eatenItems.reduce((sum, it) => sum + (Number(it.grams) || 0), 0);
    const eatenFiberG = eatenItems.reduce((sum, it) => sum + (Number((it as any).fiber_g) || 0), 0);
    const fastCarbsMeals = summary.meals.filter((m) =>
      m.items.some((it) => (it as any).satiety_profile === "fast_carbs_solo"),
    ).length;
    const hist = await historyRange(env.DB, user.id, addDaysIso(date, -7), addDaysIso(date, -1), today);
    const mealDays7d = hist.filter((d) => d.has_meals);
    const avgKcal7d = rollingAvg7(mealDays7d.map((d) => d.kcal));
    const avgProtein7d = rollingAvg7(mealDays7d.map((d) => d.protein_g));
    const avgCarbs7d = rollingAvg7(mealDays7d.map((d) => d.carbs_g));
    const avgFat7d = rollingAvg7(mealDays7d.map((d) => d.fat_g));
    const topUps = suggestTopUps(
      summary.remaining,
      settings.goal_mode,
      profile,
      medicalGuidance?.flags,
      settings.health_state,
    );
    const topUpHints = topUps.items.slice(0, 3).map((t) => `${t.name} (${t.portion}, Б ${Math.round(t.protein_g)} г, Ж ${t.fat_label})`);

    const goalDetail = formatGoalTargetSummary({
      goalMode: settings.goal_mode,
      currentWeightKg: user.weight_kg,
      targetWeightKg: settings.target_weight_kg,
      targetMonths: settings.target_months,
      goalNote: settings.goal_note,
    });
    const completion = await completeText(
      env,
      [
        { role: "system", content: ADVICE_SYSTEM_PROMPT },
        {
          role: "user",
          content: buildDayCoachPrompt({
            timeNow: timeStr,
            goalMode: settings.goal_mode,
            goalDetail,
            healthState: settings.health_state,
            kcalTarget: summary.targets.kcal,
            proteinTarget: summary.targets.protein_g,
            fatTarget: summary.targets.fat_g,
            carbsTarget: summary.targets.carbs_g,
            eatenKcal: summary.eaten.kcal,
            eatenProtein: summary.eaten.protein_g,
            eatenFat: summary.eaten.fat_g,
            eatenCarbs: summary.eaten.carbs_g,
            carbsToday: summary.eaten.carbs_g,
            fatToday: summary.eaten.fat_g,
            remainingKcal: summary.remaining.kcal,
            remainingProtein: summary.remaining.protein_g,
            remainingFat: summary.remaining.fat_g,
            remainingCarbs: summary.remaining.carbs_g,
            eatenGrams,
            eatenFiberG,
            fastCarbsMeals,
            avgKcal7d,
            avgProtein7d,
            avgCarbs7d,
            avgFat7d,
            eatenList,
            steps: summary.steps,
            stepsGoalMin: settings.steps_goal_min,
            stepsGoalMax: settings.steps_goal_max,
            waterMl: summary.water_ml,
            waterGoalMl: settings.water_goal_ml,
            holidayMode: settings.holiday_mode,
            maintenanceKcal: settings.maintenance_kcal,
            allergies: profile.allergies,
            dislikedFoods: profile.disliked_foods,
            favoriteFoods: profile.favorite_foods || safeRecentFoods.join(", "),
            cuisines: profile.preferred_cuisines || profile.dietary_notes,
            medicalFlags,
            cycleNote,
            recoveryMetrics,
            checkin: checkin
              ? `энергия ${checkin.energy}/5, настроение ${checkin.mood}/5, сон ${checkin.sleep_hours ?? "не указан"} ч, качество сна ${checkin.sleep_quality ?? "не указано"}/5, усталость мышц ${checkin.soreness ?? "не указана"}/5${needsRecovery(ctx) ? ", сегодня лучше бережнее" : ""}`
              : "чек-ин сегодня ещё не отмечен",
            workoutToday,
            venue: settings.training_venue,
            equipment: profile.equipment,
            fitnessLevel: profile.fitness_level,
            preferredPace: profile.preferred_pace,
            trainingFocus: profile.training_focus,
            topUpHints,
            constraintsNotes: profile.constraints_notes,
            question,
          }),
        },
      ],
      { task: "text", temperature: 0.45, maxTokens: 320 },
    );
    const clean = sanitizeRussianText(completion.text);
    await saveCoachCache(env.DB, user.id, date, stateHash, clean, completion.model);
    return json({ text: clean, demo: false, model: completion.model, cached: false });
  } catch {
    const text = sanitizeRussianText(demoCoachAdvice(ctx));
    // Do NOT persist transient fallback failures into coach_cache forever
    return json({ text, demo: true, model: "demo-fallback", cached: false });
  }
});
