import { needsRecovery, type CoachContext } from "../../../shared/coach";
import { TRAINING_FOCUS_LABEL } from "../../../shared/context";
import { computeCycleStatus } from "../../../shared/cycle";
import { suggestTopUps } from "../../../shared/foods";
import { analyzeMedicalProfile, formatMedicalGuidanceForPrompt } from "../../../shared/medical-rules";
import { addDaysIso, formatGoalTargetSummary, rollingAvg7 } from "../../../shared/nutrition";
import { sanitizeRussianText } from "../../../shared/sanitize";
import { isDataUrlImage } from "../../../shared/photo";
import type { PreferredPace, TrainingFocus, TrainingVenue } from "../../../shared/types";
import { isDemoAi } from "../../lib/env";
import { json, withUser } from "../../lib/handler";
import { HttpError, readJson } from "../../lib/http";
import { completeJson, type ChatMessage } from "../../lib/openrouter";
import { enforceAiRateLimit } from "../../lib/ratelimit";
import {
  getCheckin,
  getCycleLog,
  getHealthProfile,
  getSettings,
  getSummary,
  getWorkoutPlan,
  historyRange,
  medicalFlagsSummary,
  recentFoodNames,
  userToday,
} from "../../lib/store";
import { sanitizeText } from "../../lib/validate";

export const MAX_COACH_CHAT_IMAGE_CHARS = 2_800_000;
export const DEFAULT_COACH_PHOTO_PROMPT = "Разбери это фото в контексте моей цели и дня.";

export interface CoachMealActionItem {
  name: string;
  grams: number;
  kcal: number;
  protein_g: number;
  fat_g: number;
  carbs_g: number;
}

export type CoachChatMealType = "breakfast" | "lunch" | "dinner" | "snack";

export type CoachChatAction =
  | { type: "update_pace"; label: string; payload: { preferred_pace: PreferredPace } }
  | { type: "update_venue"; label: string; payload: { training_venue: TrainingVenue } }
  | { type: "update_focus"; label: string; payload: { training_focus: TrainingFocus } }
  | { type: "update_steps"; label: string; payload: { steps_goal_min: number; steps_goal_max: number } }
  | {
      type: "update_schedule";
      label: string;
      payload: {
        wake_time?: string;
        quiet_from?: string;
        quiet_to?: string;
        day_cutoff_hour?: number;
        day_cutoff_min?: number;
      };
    }
  | {
      type: "update_weight";
      label: string;
      payload: { weight_kg?: number; target_weight_kg?: number; target_months?: number };
    }
  | {
      type: "update_preferences";
      label: string;
      payload: { add_favorite?: string; add_disliked?: string; add_allergy?: string; add_cuisines?: string };
    }
  | {
      type: "add_medical_note";
      label: string;
      payload: { add_injury?: string; add_medical_note?: string; add_medical_condition?: string };
    }
  | { type: "rebuild_plan"; label: string; payload: Record<string, never> }
  | {
      type: "log_meal";
      label: string;
      payload: {
        meal_type: CoachChatMealType;
        items: CoachMealActionItem[];
      };
    };

export interface CoachChatMessageDTO {
  id: number;
  role: "user" | "assistant";
  content: string;
  action: CoachChatAction | null;
  created_at: string;
}

const VALID_PACES = new Set<PreferredPace>(["gentle", "moderate", "steady"]);
const VALID_VENUES = new Set<TrainingVenue>(["gym", "home", "outdoor", "mixed"]);
const VALID_FOCUSES = new Set<TrainingFocus>([
  "full_body",
  "glutes_legs",
  "chest_arms",
  "back_posture",
  "core_fatloss",
  "martial_arts",
]);

const VALID_CHAT_MEAL_TYPES = new Set<CoachChatMealType>(["breakfast", "lunch", "dinner", "snack"]);

const DEFAULT_ACTION_LABELS: Record<CoachChatAction["type"], string> = {
  update_pace: "Обновить интенсивность",
  update_venue: "Сменить площадку",
  update_focus: "Изменить фокус тренировок",
  update_steps: "Обновить цель шагов",
  update_schedule: "Обновить график и тихие часы",
  update_weight: "Записать вес и цель",
  update_preferences: "Дополнить вкусы и аллергии",
  add_medical_note: "Дополнить медпрофиль",
  rebuild_plan: "Пересобрать план тренировок",
  log_meal: "Записать в дневник",
};

function validateMealItems(rawItems: unknown): CoachMealActionItem[] | null {
  if (!Array.isArray(rawItems) || rawItems.length < 1 || rawItems.length > 8) return null;
  const items: CoachMealActionItem[] = [];
  for (const entry of rawItems) {
    if (!entry || typeof entry !== "object") return null;
    const it = entry as Record<string, unknown>;
    const name = typeof it.name === "string" ? sanitizeRussianText(it.name).slice(0, 100) : "";
    const grams = Number(it.grams);
    const kcal = Number(it.kcal);
    const protein_g = Number(it.protein_g);
    const fat_g = Number(it.fat_g);
    const carbs_g = Number(it.carbs_g);
    if (
      !name ||
      !Number.isFinite(grams) ||
      grams <= 0 ||
      grams > 5000 ||
      !Number.isFinite(kcal) ||
      kcal < 0 ||
      kcal > 6000 ||
      !Number.isFinite(protein_g) ||
      protein_g < 0 ||
      protein_g > 500 ||
      !Number.isFinite(fat_g) ||
      fat_g < 0 ||
      fat_g > 500 ||
      !Number.isFinite(carbs_g) ||
      carbs_g < 0 ||
      carbs_g > 1000
    ) {
      return null;
    }
    items.push({
      name,
      grams: Math.round(grams),
      kcal: Math.round(kcal),
      protein_g: Math.round(protein_g * 10) / 10,
      fat_g: Math.round(fat_g * 10) / 10,
      carbs_g: Math.round(carbs_g * 10) / 10,
    });
  }
  return items;
}

function formatLogMealLabel(title: string, items: CoachMealActionItem[]): string {
  const totalKcal = Math.round(items.reduce((s, it) => s + it.kcal, 0));
  const p = Math.round(items.reduce((s, it) => s + it.protein_g, 0));
  const f = Math.round(items.reduce((s, it) => s + it.fat_g, 0));
  const c = Math.round(items.reduce((s, it) => s + it.carbs_g, 0));
  const mealTitle =
    sanitizeRussianText(title).slice(0, 36) || sanitizeRussianText(items[0]?.name || "приём").slice(0, 36);
  return `Записать: ${mealTitle} — ${totalKcal} ккал (Б ${p} · Ж ${f} · У ${c})`;
}

export function validateCoachChatImage(rawImage: unknown): string | null {
  if (rawImage === undefined || rawImage === null || rawImage === "") return null;
  if (typeof rawImage !== "string") {
    throw new HttpError("Некорректный формат изображения", 400);
  }
  const trimmed = rawImage.trim();
  if (!trimmed) return null;
  if (trimmed.length > MAX_COACH_CHAT_IMAGE_CHARS) {
    throw new HttpError("Фото слишком большое (макс. ~2 МБ)", 413);
  }
  if (!isDataUrlImage(trimmed)) {
    throw new HttpError("Поддерживаются только фото в формате JPEG, PNG, WebP или HEIC", 400);
  }
  return trimmed;
}

export function validateCoachAction(raw: unknown): CoachChatAction | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const type = obj.type;
  const payload = (obj.payload && typeof obj.payload === "object" ? obj.payload : {}) as Record<string, unknown>;
  const rawLabel = typeof obj.label === "string" ? sanitizeRussianText(obj.label).slice(0, 110) : "";

  if (type === "update_pace") {
    const pace = payload.preferred_pace;
    if (typeof pace === "string" && VALID_PACES.has(pace as PreferredPace)) {
      return {
        type,
        label: rawLabel || DEFAULT_ACTION_LABELS.update_pace,
        payload: { preferred_pace: pace as PreferredPace },
      };
    }
    return null;
  }

  if (type === "update_venue") {
    const venue = payload.training_venue;
    if (typeof venue === "string" && VALID_VENUES.has(venue as TrainingVenue)) {
      return {
        type,
        label: rawLabel || DEFAULT_ACTION_LABELS.update_venue,
        payload: { training_venue: venue as TrainingVenue },
      };
    }
    return null;
  }

  if (type === "update_focus") {
    const focus = payload.training_focus;
    if (typeof focus === "string" && VALID_FOCUSES.has(focus as TrainingFocus)) {
      return {
        type,
        label: rawLabel || DEFAULT_ACTION_LABELS.update_focus,
        payload: { training_focus: focus as TrainingFocus },
      };
    }
    return null;
  }

  if (type === "update_steps") {
    const min = Math.round(Number(payload.steps_goal_min));
    const max = Math.round(Number(payload.steps_goal_max));
    if (
      Number.isFinite(min) &&
      Number.isFinite(max) &&
      min >= 2500 &&
      min <= 20000 &&
      max >= min &&
      max <= 25000
    ) {
      return {
        type,
        label: rawLabel || `Цель шагов: ${min}-${max}`,
        payload: { steps_goal_min: min, steps_goal_max: max },
      };
    }
    return null;
  }

  if (type === "update_schedule") {
    const out: {
      wake_time?: string;
      quiet_from?: string;
      quiet_to?: string;
      day_cutoff_hour?: number;
      day_cutoff_min?: number;
    } = {};
    const hhmm = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
    if (typeof payload.wake_time === "string" && hhmm.test(payload.wake_time.trim())) {
      out.wake_time = payload.wake_time.trim();
    }
    if (typeof payload.quiet_from === "string" && hhmm.test(payload.quiet_from.trim())) {
      out.quiet_from = payload.quiet_from.trim();
    }
    if (typeof payload.quiet_to === "string" && hhmm.test(payload.quiet_to.trim())) {
      out.quiet_to = payload.quiet_to.trim();
    }
    if (payload.day_cutoff_hour !== undefined) {
      const h = Math.round(Number(payload.day_cutoff_hour));
      if (Number.isFinite(h) && h >= 0 && h <= 6) out.day_cutoff_hour = h;
    }
    if (payload.day_cutoff_min !== undefined) {
      const m = Math.round(Number(payload.day_cutoff_min));
      if (m === 0 || m === 30) out.day_cutoff_min = m;
    }
    if (!Object.keys(out).length) return null;
    return {
      type,
      label: rawLabel || DEFAULT_ACTION_LABELS.update_schedule,
      payload: out,
    };
  }

  if (type === "update_weight") {
    const out: { weight_kg?: number; target_weight_kg?: number; target_months?: number } = {};
    if (payload.weight_kg !== undefined && payload.weight_kg !== null) {
      const w = Math.round(Number(payload.weight_kg) * 10) / 10;
      if (Number.isFinite(w) && w >= 30 && w <= 300) out.weight_kg = w;
    }
    if (payload.target_weight_kg !== undefined && payload.target_weight_kg !== null) {
      const tw = Math.round(Number(payload.target_weight_kg) * 10) / 10;
      if (Number.isFinite(tw) && tw >= 30 && tw <= 300) out.target_weight_kg = tw;
    }
    if (payload.target_months !== undefined && payload.target_months !== null) {
      const tm = Math.round(Number(payload.target_months) * 10) / 10;
      if (Number.isFinite(tm) && tm >= 0.5 && tm <= 36) out.target_months = tm;
    }
    if (!Object.keys(out).length) return null;
    return {
      type,
      label: rawLabel || DEFAULT_ACTION_LABELS.update_weight,
      payload: out,
    };
  }

  if (type === "update_preferences") {
    const out: { add_favorite?: string; add_disliked?: string; add_allergy?: string; add_cuisines?: string } = {};
    const cleanStr = (v: unknown) => (typeof v === "string" ? sanitizeRussianText(v).slice(0, 160) : "");
    const fav = cleanStr(payload.add_favorite);
    const dis = cleanStr(payload.add_disliked);
    const alg = cleanStr(payload.add_allergy);
    const cui = cleanStr(payload.add_cuisines);
    if (fav) out.add_favorite = fav;
    if (dis) out.add_disliked = dis;
    if (alg) out.add_allergy = alg;
    if (cui) out.add_cuisines = cui;
    if (!Object.keys(out).length) return null;
    return {
      type,
      label: rawLabel || DEFAULT_ACTION_LABELS.update_preferences,
      payload: out,
    };
  }

  if (type === "add_medical_note") {
    const out: { add_injury?: string; add_medical_note?: string; add_medical_condition?: string } = {};
    const cleanStr = (v: unknown) => (typeof v === "string" ? sanitizeRussianText(v).slice(0, 220) : "");
    const inj = cleanStr(payload.add_injury);
    const note = cleanStr(payload.add_medical_note);
    const cond = cleanStr(payload.add_medical_condition);
    if (inj) out.add_injury = inj;
    if (note) out.add_medical_note = note;
    if (cond) out.add_medical_condition = cond;
    if (!Object.keys(out).length) return null;
    return {
      type,
      label: rawLabel || DEFAULT_ACTION_LABELS.add_medical_note,
      payload: out,
    };
  }

  if (type === "rebuild_plan") {
    return {
      type,
      label: rawLabel || DEFAULT_ACTION_LABELS.rebuild_plan,
      payload: {},
    };
  }

  if (type === "log_meal") {
    const rawMealType = payload.meal_type;
    const mealType: CoachChatMealType | null =
      rawMealType === undefined
        ? "snack"
        : typeof rawMealType === "string" && VALID_CHAT_MEAL_TYPES.has(rawMealType as CoachChatMealType)
          ? (rawMealType as CoachChatMealType)
          : null;
    if (!mealType) return null;
    const items = validateMealItems(payload.items);
    if (!items) return null;
    return {
      type,
      label: rawLabel || formatLogMealLabel("", items),
      payload: { meal_type: mealType, items },
    };
  }

  return null;
}

export function validateCoachMealToAction(rawMeal: unknown): CoachChatAction | null {
  if (!rawMeal || typeof rawMeal !== "object") return null;
  const obj = rawMeal as Record<string, unknown>;
  const items = validateMealItems(obj.items);
  if (!items) return null;
  const rawType = typeof obj.meal_type === "string" ? obj.meal_type.trim() : "snack";
  const mealType: CoachChatMealType = VALID_CHAT_MEAL_TYPES.has(rawType as CoachChatMealType)
    ? (rawType as CoachChatMealType)
    : "snack";
  const title = typeof obj.title === "string" ? obj.title : "";
  return validateCoachAction({
    type: "log_meal",
    label: formatLogMealLabel(title, items),
    payload: { meal_type: mealType, items },
  });
}

function parseMetaAction(metaJson: unknown): CoachChatAction | null {
  if (typeof metaJson !== "string" || !metaJson.trim()) return null;
  try {
    const parsed = JSON.parse(metaJson) as { action?: unknown };
    return validateCoachAction(parsed?.action);
  } catch {
    return null;
  }
}

async function loadRecentMessages(db: D1Database, userId: number, limit = 50): Promise<CoachChatMessageDTO[]> {
  const rows = await db
    .prepare("SELECT id, role, content, meta_json, created_at FROM coach_messages WHERE user_id = ? ORDER BY id DESC LIMIT ?")
    .bind(userId, limit)
    .all<{ id: number; role: "user" | "assistant"; content: string; meta_json: string | null; created_at: string }>();

  return (rows.results ?? [])
    .slice()
    .reverse()
    .map((r) => ({
      id: Number(r.id),
      role: r.role === "assistant" ? "assistant" : "user",
      content: String(r.content || ""),
      action: r.role === "assistant" ? parseMetaAction(r.meta_json) : null,
      created_at: String(r.created_at || ""),
    }));
}

function trimHistoryToCharBudget(messages: CoachChatMessageDTO[], maxChars = 12_000): CoachChatMessageDTO[] {
  const kept: CoachChatMessageDTO[] = [];
  let total = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    const len = msg.content.length;
    if (kept.length > 0 && total + len > maxChars) break;
    kept.push(msg);
    total += len;
  }
  return kept.reverse();
}

export function buildCoachChatSystemPrompt(contextBlock: string): string {
  return `Ты — персональный ИИ-коуч по питанию, движению и восстановлению в SmartCal.
Общайся с пользователем на «ты» как умный, живой и внимательный собеседник. Никаких роботизированных шаблонов, канцелярита, стыда, нотаций и англицизмов.
Отвечай предметно, конкретно и глубоко: опирайся на реальные цифры пользователя (съедено сегодня, остаток КБЖУ, 7-дневное среднее, вода, шаги, сон, пульс/стресс и текущий план тренировок) и на предыдущие сообщения в диалоге.
Если пользователь не согласен, сомневается или спорит про нагрузку, шаги, калории или упражнения — честно и аргументированно разбери плюсы и минусы его позиции, объясни логику текущего плана и предложи конкретный компромисс.

Строгое соблюдение системных правил (нельзя нарушать или обходить):
1. Клинические правила и безопасность: не ставь диагнозы, не назначай лекарства и БАДы. Всегда учитывай режим «calm» (ремиссия — не навязывай лишние запреты) против «flare» (обострение) и все активные медицинские флаги, травмы, аллергии и нелюбимые продукты.
2. Двусторонняя связь еда ↔ тренировки: оценивай питание в связке с нагрузкой и шагами, а тренировки — с учётом дефицита/профицита калорий, белка и восстановления.
3. Опирайся только на актуальный контекст пользователя ниже и историю диалога. Не выдумывай числа, анализы или тренировки, которых нет в контексте.
4. Пиши СТРОГО кириллицей на чистом русском языке (никаких китайских иероглифов и лишних англицизмов), ясно и содержательно (3–7 предложений; ответ может озвучиваться голосом), без markdown-разметки (без **, ##, списков со звёздочками).

Строгие границы темы:
- Обсуждай ТОЛЬКО питание, воду и гидратацию, фото еды и этикеток, тренировки, технику упражнений и инвентарь, восстановление, сон, шаги, вес и цели SmartCal.
- Если пользователь уводит разговор на посторонние темы (программирование, политика, шутки, викторины, отвлечённая болтовня о погоде, не связанная с тренировкой, и т.п.) или присылает фото не по теме — не поддерживай постороннюю беседу, а вежливо и коротко за 1–2 предложения верни фокус к питанию, тренировкам или самочувствию, и верни "action": null.

Фото и кнопка записи еды:
- Если пользователь прикрепил фото блюда, напитка или этикетки, оцени его с учётом остатка КБЖУ на день и медограничений. Если фото — еда или напиток, которые можно сразу записать в дневник, добавь необязательное поле "meal": {"title": "короткое название", "meal_type": "breakfast"|"lunch"|"dinner"|"snack", "items": [{"name": "продукт", "grams": 150, "kcal": 220, "protein_g": 20, "fat_g": 6, "carbs_g": 18}]} (от 1 до 8 позиций). Если на фото не еда или запись не нужна — не добавляй "meal" (или укажи null).
- Поле "action" добавляй только тогда, когда корректировка действительно уместна и пользователь просит или соглашается что-то поменять (интенсивность, площадку, фокус тренировок, цель шагов или пересборку плана). Для обычных вопросов, обсуждений еды и разъяснений возвращай "action": null.

Допустимые значения "action" (строго по схеме):
- {"type": "update_pace", "label": "короткая кнопка на русском", "payload": {"preferred_pace": "gentle" | "moderate" | "steady"}}
- {"type": "update_venue", "label": "короткая кнопка на русском", "payload": {"training_venue": "gym" | "home" | "outdoor" | "mixed"}}
- {"type": "update_focus", "label": "короткая кнопка на русском", "payload": {"training_focus": "full_body" | "glutes_legs" | "chest_arms" | "back_posture" | "core_fatloss" | "martial_arts"}}
- {"type": "update_steps", "label": "короткая кнопка на русском", "payload": {"steps_goal_min": 2500..20000, "steps_goal_max": min..25000}}
- {"type": "update_schedule", "label": "короткая кнопка на русском", "payload": {"wake_time": "HH:MM", "quiet_from": "HH:MM", "quiet_to": "HH:MM", "day_cutoff_hour": 0..6, "day_cutoff_min": 0|30}}
- {"type": "update_weight", "label": "короткая кнопка на русском", "payload": {"weight_kg": 30..300, "target_weight_kg": 30..300, "target_months": 0.5..36}}
- {"type": "update_preferences", "label": "короткая кнопка на русском", "payload": {"add_favorite": "что добавить", "add_disliked": "что добавить", "add_allergy": "что добавить", "add_cuisines": "кухни"}}
- {"type": "add_medical_note", "label": "короткая кнопка на русском", "payload": {"add_injury": "новая травма/ограничение", "add_medical_note": "заметка", "add_medical_condition": "новое состояние"}}
- {"type": "rebuild_plan", "label": "короткая кнопка на русском", "payload": {}}
Перед изменением этих полей обязательно коротко спроси подтверждение в ответе и приложи action-кнопку. Удалять или затирать существующие диагнозы и аллергии ЗАПРЕЩЕНО (можно только дополнять новыми); менять PIN или произвольно переписывать ккал в обход расчёта нельзя.

Отвечай ТОЛЬКО валидным JSON:
{
  "reply": "твой живой, предметный ответ пользователю на русском",
  "action": null,
  "meal": null
}

Актуальный контекст пользователя:
${contextBlock}`;
}

function buildDemoReply(
  userText: string,
  opts: {
    summary: Awaited<ReturnType<typeof getSummary>>;
    settings: Awaited<ReturnType<typeof getSettings>>;
    profile: Awaited<ReturnType<typeof getHealthProfile>>;
    planTitle: string | null;
    isFlare: boolean;
    hasImage?: boolean;
  },
): { reply: string; action: CoachChatAction | null } {
  const low = userText.toLowerCase();
  const { summary, settings, profile, planTitle, isFlare, hasImage } = opts;

  if (hasImage) {
    const remKcal = Math.round(summary.remaining.kcal);
    const remProt = Math.round(summary.remaining.protein_g);
    return {
      reply: `Фото получил! В демо-режиме нет доступа к визуальной модели, поэтому тарелку или этикетку лучше разобрать после подключения ключа ИИ. А на сегодня у тебя осталось ${remKcal} ккал и ${remProt} г белка — подскажи, что на снимке, и я помогу прикинуть в рамках дня.`,
      action: null,
    };
  }

  if (/шаг/.test(low) && /(меньше|сниз|убав|тяжел|сложн|много)/.test(low)) {
    const nextMin = Math.max(2500, Math.round((settings.steps_goal_min - 1500) / 500) * 500);
    const nextMax = Math.max(nextMin + 1500, Math.min(25000, Math.round((settings.steps_goal_max - 1500) / 500) * 500));
    return {
      reply: `Понял тебя, давай сделаем цель по шагам комфортнее — ${nextMin}–${nextMax} в день. Нажми кнопку ниже, чтобы сразу обновить цель и подстроить план.`,
      action: {
        type: "update_steps",
        label: `Шаги ${nextMin}–${nextMax}`,
        payload: { steps_goal_min: nextMin, steps_goal_max: nextMax },
      },
    };
  }

  if (/(лайт|полегче|сниз|мягче|устал|нагрузк)/.test(low) && !/повыс|больше|максим/.test(low)) {
    const nextPace: PreferredPace = profile.preferred_pace === "steady" ? "moderate" : "gentle";
    return {
      reply: isFlare
        ? "Сейчас активен щадящий режим — давай точно не будем перегружаться. Могу переключить темп на «Лайт» и пересобрать план под мягкое восстановление."
        : `Если чувствуешь, что темп сейчас великоват, разумно перейти на режим «${nextPace === "gentle" ? "Лайт" : "Рабочий"}». Можешь применить это одной кнопкой ниже.`,
      action: {
        type: "update_pace",
        label: nextPace === "gentle" ? "Включить темп Лайт" : "Снизить до Рабочего",
        payload: { preferred_pace: nextPace },
      },
    };
  }

  if (/(пересоб|обнови план|новый план)/.test(low)) {
    return {
      reply: "Готов пересобрать план с учётом твоих текущих параметров, самочувствия и цели по шагам. Нажми кнопку ниже, и через пару секунд появится свежая неделя.",
      action: {
        type: "rebuild_plan",
        label: "Пересобрать план",
        payload: {},
      },
    };
  }

  if (/(почему|зачем|план)/.test(low)) {
    const focusRu = TRAINING_FOCUS_LABEL[profile.training_focus || "full_body"] || "всё тело";
    return {
      reply: `Твой текущий маршрут${planTitle ? ` («${planTitle}»)` : ""} собран под площадку «${settings.training_venue}», фокус «${focusRu}» и цель ${settings.steps_goal_min}–${settings.steps_goal_max} шагов${isFlare ? " с учётом щадящего режима" : ""}. Если хочется изменить нагрузку или фокус — просто скажи, и я предложу кнопку для быстрого обновления.`,
      action: null,
    };
  }

  const remKcal = Math.round(summary.remaining.kcal);
  const remProt = Math.round(summary.remaining.protein_g);
  const remFat = Math.round(summary.remaining.fat_g);
  const remCarbs = Math.round(summary.remaining.carbs_g);
  return {
    reply: `На сегодня у тебя осталось ${remKcal} ккал, Б ${remProt} г, Ж ${remFat} г и У ${remCarbs} г. Ориентируйся на спокойный добор белка без перегрузки по жирам, а если хочешь скорректировать темп, шаги или план тренировок — напиши, что именно поменять.`,
    action: null,
  };
}

export const onRequestGet = withUser(async ({ env, user }) => {
  const messages = await loadRecentMessages(env.DB, user.id, 50);
  return json({ messages });
});

export const onRequestDelete = withUser(async ({ env, user }) => {
  await env.DB.prepare("DELETE FROM coach_messages WHERE user_id = ?").bind(user.id).run();
  return json({ ok: true, messages: [] });
});

export const onRequestPost = withUser(async ({ request, env, user }) => {
  const body = await readJson<{ message?: string; image?: string }>(request).catch(
    (): { message?: string; image?: string } => ({}),
  );
  const image = validateCoachChatImage(body?.image);
  const rawMessage = sanitizeText(body?.message, 1000);
  if (!rawMessage && !image) {
    throw new HttpError("Напиши вопрос или прикрепи фото", 400);
  }
  const message = rawMessage || DEFAULT_COACH_PHOTO_PROMPT;
  const storedUserContent = image ? `[Фото] ${message}` : message;

  const settings = await getSettings(env.DB, user.id);
  if (!settings.module_coach) {
    throw new HttpError("Модуль «Коуч» выключен в профиле", 403);
  }

  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  const nowIso = new Date().toISOString();

  await env.DB.prepare(
    "INSERT INTO coach_messages (user_id, role, content, meta_json, created_at) VALUES (?, 'user', ?, NULL, ?)",
  )
    .bind(user.id, storedUserContent, nowIso)
    .run();

  const [summary, profile, checkin, plan, hist, recentFoods, medicalFlagsRaw, cycle, metricsRow] = await Promise.all([
    getSummary(env.DB, user.id, today),
    getHealthProfile(env.DB, user.id),
    getCheckin(env.DB, user.id, today),
    settings.module_workouts ? getWorkoutPlan(env.DB, user.id, today, today) : Promise.resolve(null),
    historyRange(env.DB, user.id, addDaysIso(today, -7), addDaysIso(today, -1), today),
    recentFoodNames(env.DB, user.id),
    settings.module_medical ? medicalFlagsSummary(env.DB, user.id) : Promise.resolve(""),
    settings.module_cycle ? getCycleLog(env.DB, user.id, today) : Promise.resolve(null),
    env.DB.prepare(
      "SELECT date, steps, resting_hr, stress_score, sleep_minutes, sleep_quality FROM daily_metrics WHERE user_id = ? ORDER BY date DESC LIMIT 1",
    )
      .bind(user.id)
      .first<{
        date: string;
        steps: number | null;
        resting_hr: number | null;
        stress_score: number | null;
        sleep_minutes: number | null;
        sleep_quality: number | null;
      }>()
      .catch(() => null),
  ]);

  const injuriesText = profile.injuries || "";
  const condText = settings.module_medical ? profile.medical_conditions : "";
  const notesText = [settings.module_medical ? profile.medical_notes : "", injuriesText].filter(Boolean).join("\n");
  const medicalGuidance =
    settings.module_medical || injuriesText.trim()
      ? analyzeMedicalProfile(condText, notesText, medicalFlagsRaw, settings.health_state)
      : undefined;
  const medicalBlock = formatMedicalGuidanceForPrompt(medicalGuidance, "advice");
  const isFlare = settings.health_state === "flare" || Boolean(medicalGuidance?.flags.flareMode);

  const mealDays7d = hist.filter((d) => d.has_meals);
  const avgKcal7d = rollingAvg7(mealDays7d.map((d) => d.kcal));
  const avgProtein7d = rollingAvg7(mealDays7d.map((d) => d.protein_g));
  const avgCarbs7d = rollingAvg7(mealDays7d.map((d) => d.carbs_g));
  const avgFat7d = rollingAvg7(mealDays7d.map((d) => d.fat_g));

  const todayPlan = plan?.days.find((d) => d.date === today);
  const workoutTodayText = !settings.module_workouts
    ? "модуль тренировок выключен"
    : todayPlan
      ? todayPlan.is_rest || todayPlan.sessions.length === 0
        ? `${todayPlan.focus || "День отдыха"} (восстановление)`
        : `${todayPlan.focus}: ${todayPlan.sessions.map((s) => s.title).join(", ")}`
      : "план на неделю ещё не собран";

  const recoveryParts: string[] = [];
  if (metricsRow?.sleep_minutes != null && metricsRow.sleep_minutes > 0) {
    const h = Math.floor(metricsRow.sleep_minutes / 60);
    const m = metricsRow.sleep_minutes % 60;
    recoveryParts.push(`сон ${h} ч ${m} мин (${metricsRow.date})`);
  }
  if (metricsRow?.sleep_quality != null) recoveryParts.push(`качество сна ${metricsRow.sleep_quality}/5`);
  if (metricsRow?.resting_hr != null) recoveryParts.push(`пульс покоя ${metricsRow.resting_hr} уд/мин`);
  if (metricsRow?.stress_score != null) recoveryParts.push(`стресс ${metricsRow.stress_score}/100`);
  if (metricsRow?.steps != null) recoveryParts.push(`шаги в трекере (${metricsRow.date}) ${metricsRow.steps}`);

  const autoCycle = settings.module_cycle
    ? computeCycleStatus(settings.cycle_last_start, settings.cycle_length, today)
    : null;
  const cycleText =
    settings.module_cycle && !settings.cycle_hide_tips
      ? autoCycle
        ? `день ${autoCycle.day}/${autoCycle.cycleLength}, ${autoCycle.phaseLabel}`
        : cycle?.phase || ""
      : "";

  const topUps = suggestTopUps(
    summary.remaining,
    settings.goal_mode,
    profile,
    medicalGuidance?.flags,
    settings.health_state,
  );

  const goalSummary = formatGoalTargetSummary({
    goalMode: settings.goal_mode,
    currentWeightKg: user.weight_kg,
    targetWeightKg: settings.target_weight_kg,
    targetMonths: settings.target_months,
    goalNote: settings.goal_note,
  });

  const eatenText = summary.meals
    .map((m) => `${m.meal_type}: ${m.items.map((it) => `${it.name} ${Math.round(it.grams)} г`).join(", ")}`)
    .join("; ");

  const coachCtxForCheckin: CoachContext = {
    displayName: user.display_name,
    weekStart: today,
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
    recentFoods,
    loggedDays: summary.meals.length ? 1 : 0,
    medicalFlags: medicalFlagsRaw,
    medicalGuidance,
  };

  const contextLines = [
    `Имя: ${user.display_name}, дата: ${today}`,
    `Цель: ${settings.goal_mode}${goalSummary ? ` (${goalSummary})` : ""}, текущий вес: ${summary.weight_kg ?? user.weight_kg ?? "не указан"} кг`,
    `Состояние здоровья: ${settings.health_state === "flare" ? "flare (обострение, щадящий режим)" : isFlare ? "активные маркеры обострения (щадящий режим)" : "calm (ремиссия / спокойно)"}`,
    `Норма дня: ${Math.round(summary.targets.kcal)} ккал, Б ${Math.round(summary.targets.protein_g)} г, Ж ${Math.round(summary.targets.fat_g)} г, У ${Math.round(summary.targets.carbs_g)} г, вода ${summary.targets.water_goal_ml} мл`,
    `Съедено сегодня: ${Math.round(summary.eaten.kcal)} ккал, Б ${Math.round(summary.eaten.protein_g)} г, Ж ${Math.round(summary.eaten.fat_g)} г, У ${Math.round(summary.eaten.carbs_g)} г; вода ${summary.water_ml} мл`,
    `Остаток на сегодня: ${Math.round(summary.remaining.kcal)} ккал, Б ${Math.round(summary.remaining.protein_g)} г, Ж ${Math.round(summary.remaining.fat_g)} г, У ${Math.round(summary.remaining.carbs_g)} г`,
    `Блюда сегодня: ${eatenText || "пока ничего"}`,
    `7-дневное среднее: ${avgKcal7d != null ? `${Math.round(avgKcal7d)} ккал, Б ${Math.round(avgProtein7d || 0)} г, Ж ${Math.round(avgFat7d || 0)} г, У ${Math.round(avgCarbs7d || 0)} г` : "недостаточно данных"}`,
    `Шаги сегодня: ${summary.steps ?? "нет данных"} (цель ${settings.steps_goal_min}-${settings.steps_goal_max})`,
    `Чек-ин сегодня: ${checkin ? `энергия ${checkin.energy}/5, настроение ${checkin.mood}/5, сон ${checkin.sleep_hours ?? "нет"} ч, усталость ${checkin.soreness ?? "нет"}/5${needsRecovery(coachCtxForCheckin) ? " (нужно бережнее)" : ""}` : "не заполнен"}`,
    `Тренировки: площадка=${settings.training_venue}, темп=${profile.preferred_pace}, фокус=${profile.training_focus || "full_body"} (${TRAINING_FOCUS_LABEL[profile.training_focus || "full_body"] || "всё тело"}), инвентарь=${profile.equipment}`,
    `План на неделю: ${plan ? `${plan.title} — ${plan.summary}` : "не собран"}; сегодня: ${workoutTodayText}`,
    recoveryParts.length ? `Метрики восстановления: ${recoveryParts.join(", ")}` : "",
    cycleText ? `Цикл: ${cycleText}` : "",
    profile.allergies ? `Аллергии: ${profile.allergies}` : "",
    profile.disliked_foods ? `Нелюбимые продукты: ${profile.disliked_foods}` : "",
    profile.injuries ? `Травмы/ограничения: ${profile.injuries}` : "",
    profile.constraints_notes ? `Заметки режима: ${profile.constraints_notes}` : "",
    medicalFlagsRaw ? `Медданные: ${medicalFlagsRaw}` : "",
    medicalBlock ? `Медправила: ${medicalBlock}` : "",
    topUps.items.length
      ? `Безопасные варианты добора белка: ${topUps.items.slice(0, 3).map((t) => `${t.name} (${t.portion})`).join(", ")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  const historyRows = trimHistoryToCharBudget(await loadRecentMessages(env.DB, user.id, 40), 12_000);
  const openRouterMessages: ChatMessage[] = [
    { role: "system", content: buildCoachChatSystemPrompt(contextLines) },
    ...historyRows.map((m, idx) => {
      if (image && idx === historyRows.length - 1 && m.role === "user") {
        return {
          role: "user" as const,
          content: [
            { type: "text", text: message },
            { type: "image_url", image_url: { url: image } },
          ],
        };
      }
      return {
        role: m.role,
        content: m.content,
      };
    }),
  ];

  let reply = "";
  let action: CoachChatAction | null = null;
  let model = "demo-local";
  let demo = true;

  if (!isDemoAi(env)) {
    await enforceAiRateLimit(env.DB, user.id, env);
    try {
      const completion = await completeJson(env, openRouterMessages, {
        task: image ? "vision" : "text",
        reasoningEffort: "none",
        temperature: 0.55,
        maxTokens: 1400,
        timeoutMs: 22_000,
        totalBudgetMs: 42_000,
      });
      const parsed = (completion.json && typeof completion.json === "object" ? completion.json : {}) as Record<
        string,
        unknown
      >;
      const rawReply = typeof parsed.reply === "string" ? parsed.reply : "";
      const cleanReply = sanitizeRussianText(rawReply);
      if (cleanReply) {
        reply = cleanReply;
        action = validateCoachAction(parsed.action) ?? validateCoachMealToAction(parsed.meal);
        model = completion.model;
        demo = false;
      }
    } catch {
      // Fallback to local helpful reply below
      model = "demo-fallback";
    }
  }

  if (!reply) {
    const fallback = buildDemoReply(message, {
      summary,
      settings,
      profile,
      planTitle: plan?.title ?? null,
      isFlare,
      hasImage: Boolean(image),
    });
    reply = sanitizeRussianText(fallback.reply);
    action = fallback.action;
    if (model !== "demo-fallback") model = "demo-local";
    demo = true;
  }

  const metaJson = action ? JSON.stringify({ action }) : null;
  await env.DB.prepare(
    "INSERT INTO coach_messages (user_id, role, content, meta_json, created_at) VALUES (?, 'assistant', ?, ?, ?)",
  )
    .bind(user.id, reply, metaJson, new Date().toISOString())
    .run();

  const messages = await loadRecentMessages(env.DB, user.id, 50);
  return json({ reply, action, messages, model, demo });
});
