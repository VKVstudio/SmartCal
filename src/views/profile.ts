import { escapeHtml } from "../format";
import { icons } from "../icons";
import { markerStatusLabel, ru } from "../i18n/ru";
import { PASSWORD_MAX_LENGTH } from "../../shared/password";
import { formatRuRange } from "../../shared/exercises";
import { analyzeMedicalProfile } from "../../shared/medical-rules";
import { calculateMifflinTargets, formatGoalTargetSummary } from "../../shared/nutrition";
import { getUiVisual, type UiVisualKey } from "../../shared/visuals";

export type ActivityBridgeInfo = {
  needed_extra_kcal: number;
  suggested_steps_min: number;
  suggested_steps_max: number;
  suggested_workouts_per_week: number;
  projected_months: number;
  text: string;
};

export type MifflinExtendedInput = Parameters<typeof calculateMifflinTargets>[0] & {
  training_venue?: string | null;
  equipment?: string | null;
  preferred_pace?: string | null;
};

export type MifflinExtendedResult = ReturnType<typeof calculateMifflinTargets> & {
  activity_bridge?: ActivityBridgeInfo | null;
};

export function inferGoalMode(
  currentGoalMode: string,
  weightKg: number | null,
  targetWeightKg: number | null,
): "lose" | "maintain" | "gain" | "health" {
  if (weightKg != null && Number.isFinite(weightKg) && targetWeightKg != null && Number.isFinite(targetWeightKg)) {
    if (targetWeightKg < weightKg - 0.5) return "lose";
    if (targetWeightKg > weightKg + 0.5) return "gain";
  }
  return currentGoalMode === "maintain" || currentGoalMode === "gain" || currentGoalMode === "health"
    ? currentGoalMode
    : "lose";
}

export function buildMedicalGuidance(settings: any, healthProfile: any, markers: any[]) {
  const s = settings || {};
  const p = healthProfile || {};
  const markersText = (markers || [])
    .map((m) => `${m.name}: ${m.value} ${m.unit || ""} (${m.status || ""})`)
    .join("\n");
  const injuriesText = String(p.injuries || "");
  if (!s.module_medical && !injuriesText.trim()) return null;
  return analyzeMedicalProfile(
    s.module_medical ? p.medical_conditions || "" : "",
    [s.module_medical ? p.medical_notes || "" : "", injuriesText].filter(Boolean).join("\n"),
    s.module_medical ? markersText : "",
    s.health_state || "calm",
  );
}

function opt(value: string, label: string, current: string) {
  return `<option value="${value}" ${current === value ? "selected" : ""}>${label}</option>`;
}

function toggleRow(name: string, label: string, hint: string, checked: boolean) {
  return `
    <label class="toggle-row">
      <div>
        <strong>${label}</strong>
        <small class="muted">${hint}</small>
      </div>
      <input type="checkbox" class="switch-input" name="${name}" ${checked ? "checked" : ""} />
      <span class="switch-track"></span>
    </label>`;
}

export function profileView(state: {
  me: any;
  healthProfile: any;
  medicalMarkers: any[];
  labDraft: any[] | null;
  installStandalone?: boolean;
  syncTokenRaw?: string | null;
  activityDraft?: any | null;
  uiVisualSeed?: number;
}) {
  const u = state.me.user;
  const s = state.me.settings;
  const p = state.healthProfile || {};
  const today = state.me.today || new Date().toISOString().slice(0, 10);
  const medGuidance = buildMedicalGuidance(s, p, state.medicalMarkers || []);
  const ageNow = u.birth_year ? Math.max(16, new Date().getFullYear() - Number(u.birth_year)) : 35;
  const weightNum = u.weight_kg != null && Number.isFinite(Number(u.weight_kg)) ? Number(u.weight_kg) : null;
  const targetWeightNum =
    s.target_weight_kg != null && Number.isFinite(Number(s.target_weight_kg)) ? Number(s.target_weight_kg) : null;
  const effectiveGoalMode = inferGoalMode(s.goal_mode || "lose", weightNum, targetWeightNum);
  const mifflinSex: "male" | "female" | "other" = u.sex === "male" || u.sex === "female" ? u.sex : "other";
  const mifflinInput: MifflinExtendedInput = {
    sex: mifflinSex,
    age: ageNow,
    height_cm: Number(u.height_cm),
    weight_kg: Number(u.weight_kg),
    activity_level: s.activity_level || "sedentary",
    goal_mode: effectiveGoalMode,
    target_weight_kg: s.target_weight_kg ?? null,
    target_months: s.target_months ?? null,
    steps_goal_min: s.steps_goal_min ?? null,
    training_venue: s.training_venue ?? null,
    equipment: p.equipment ?? null,
    preferred_pace: p.preferred_pace ?? null,
    medical_flags: medGuidance?.flags ?? null,
    health_state: s.health_state || "calm",
  };
  const goalPreview: MifflinExtendedResult | null =
    u.height_cm && u.weight_kg ? (calculateMifflinTargets(mifflinInput) as MifflinExtendedResult) : null;
  const goalSummaryText = formatGoalTargetSummary({
    goalMode: effectiveGoalMode,
    currentWeightKg: u.weight_kg,
    targetWeightKg: s.target_weight_kg,
    targetMonths: s.target_months,
    goalNote: s.goal_note,
  });

  return `
    <div class="bento anim-in">
      <!-- Basic Params + Mifflin-St Jeor Calculator -->
      <form class="card span-6 stack" id="profile-form">
        <h2>${ru.profile}</h2>
        <div class="spread wrap-gap">
          <span class="field-caption">Состояние</span>
          <div class="segmented" role="group" aria-label="Состояние здоровья">
            <button type="button" class="${s.health_state !== "flare" ? "on" : ""}" data-health-state="calm">${ru.calmState}</button>
            <button type="button" class="${s.health_state === "flare" ? "on" : ""}" data-health-state="flare">${ru.flareState}</button>
          </div>
        </div>
        <label class="field-label"><span>Имя</span><input class="field" name="display_name" value="${escapeHtml(u.display_name)}" /></label>
        <div class="row-grid-2">
          <label class="field-label"><span>Пол</span>
            <select class="field" name="sex">
              <option value="" ${!u.sex ? "selected" : ""}>Не указан</option>
              ${opt("male", "Мужской", u.sex || "")}
              ${opt("female", "Женский", u.sex || "")}
            </select>
          </label>
          <label class="field-label"><span>Год рождения</span><input class="field tnum" name="birth_year" inputmode="numeric" value="${u.birth_year ?? ""}" /></label>
        </div>
        <div class="row-grid-2">
          <label class="field-label"><span>Рост, см</span><input class="field tnum" name="height_cm" inputmode="decimal" value="${u.height_cm ?? ""}" /></label>
          <label class="field-label"><span>Вес, кг</span><input class="field tnum" name="weight_kg" inputmode="decimal" value="${u.weight_kg ?? ""}" /></label>
        </div>
        <div class="row-grid-2">
          <label class="field-label"><span>Активность</span>
            <select class="field" name="activity_level">
              ${opt("sedentary", "Сидячая работа (до 4 000 бытовых шагов)", s.activity_level || "sedentary")}
              ${opt("light", "Лёгкая (прогулки 5 000–8 000 шагов)", s.activity_level || "sedentary")}
              ${opt("moderate", "Умеренная (8 000+ шагов / 2–3 тренировки)", s.activity_level || "sedentary")}
              ${opt("active", "Высокая (физическая работа / спорт)", s.activity_level || "sedentary")}
            </select>
          </label>
          <label class="field-label"><span>Цель</span>
            <select class="field" name="goal_mode">
              ${opt("lose", "Похудение (дефицит)", effectiveGoalMode)}
              ${opt("maintain", "Поддержание / рекомпозиция", effectiveGoalMode)}
              ${opt("gain", "Набор массы (профицит)", effectiveGoalMode)}
              ${opt("health", "Здоровье и энергия", effectiveGoalMode)}
            </select>
          </label>
        </div>
        <div class="row-grid-2">
          <label class="field-label"><span>Желаемый вес, кг</span><input class="field tnum" name="target_weight_kg" inputmode="decimal" placeholder="например, 95" value="${s.target_weight_kg ?? ""}" /></label>
          <label class="field-label"><span>Срок, мес.</span><input class="field tnum" name="target_months" inputmode="decimal" placeholder="например, 4.5" value="${s.target_months ?? ""}" /></label>
        </div>
        <label class="field-label"><span>Желаемый результат (по желанию)</span><input class="field" name="goal_note" placeholder="например: −10 кг за 4–5 мес и больше энергии" value="${escapeHtml(s.goal_note || "")}" /></label>
        <div class="goal-cover-card">
          <div class="goal-cover-media">
            <img src="${getUiVisual(`goal-${effectiveGoalMode}` as UiVisualKey, u.sex, state.uiVisualSeed)}" alt="" width="768" height="576" loading="lazy" />
          </div>
          <div class="goal-cover-caption">
            <p class="muted tiny">${
              effectiveGoalMode === "gain"
                ? "Фокус на комфортный профицит и энергоплотность без перегрузки ЖКТ."
                : effectiveGoalMode === "maintain"
                  ? "Фокус на 7-дневное среднее и стабильный белок."
                  : effectiveGoalMode === "health"
                    ? "Без давления по дефициту: регулярность, мягкость и ровная энергия."
                    : "Фокус на сытость: белок, умеренная энергоплотность и контроль жиров."
            }</p>
            ${
              s.target_weight_kg != null || s.goal_note
                ? `<p class="tiny"><strong>Цель:</strong> ${escapeHtml(goalSummaryText)}</p>`
                : ""
            }
            ${
              goalPreview
                ? (() => {
                    const diffKcal = Math.abs(Number(s.kcal_target || 0) - goalPreview.kcal_target) > 20;
                    const matchesRecommendedSteps =
                      Number(s.steps_goal_min || 0) === goalPreview.recommended_steps_min &&
                      Number(s.steps_goal_max || 0) === goalPreview.recommended_steps_max;
                    const matchesBridgeSteps =
                      Boolean(goalPreview.activity_bridge) &&
                      Number(s.steps_goal_min || 0) === goalPreview.activity_bridge!.suggested_steps_min &&
                      Number(s.steps_goal_max || 0) === goalPreview.activity_bridge!.suggested_steps_max;
                    const diffSteps = !matchesRecommendedSteps && !matchesBridgeSteps;
                    const diffWater = Math.abs(Number(s.water_goal_ml || 0) - goalPreview.water_goal_ml) > 100;
                    const isUnapplied = diffKcal || diffSteps || diffWater;
                    return `<p class="tiny ${isUnapplied ? "goal-pace-warn" : "muted"} tnum"><strong>${isUnapplied ? "Предлагаемый расчёт (ещё не применён):" : "Расчёт совпадает с текущими нормами:"}</strong> ${goalPreview.kcal_target} ккал · Б ${goalPreview.protein_g} г · Ж ${goalPreview.fat_g} г · вода ${goalPreview.water_goal_ml} мл · шаги ${goalPreview.recommended_steps_min}–${goalPreview.recommended_steps_max}</p>${isUnapplied ? `<p class="tiny muted">Нажми «Рассчитать нормы» и «Сохранить» ниже, чтобы обновить дневные нормы во всём приложении.</p>` : ""}`;
                  })()
                : ""
            }
            ${goalPreview?.pace_warning ? `<p class="tiny goal-pace-warn">${escapeHtml(goalPreview.pace_warning)}</p>` : ""}
            ${
              goalPreview?.health_adjustments?.length
                ? `<ul class="tiny muted" style="margin:0;padding-left:16px;display:grid;gap:2px">${goalPreview.health_adjustments.map((a) => `<li>${escapeHtml(a)}</li>`).join("")}</ul>`
                : ""
            }
          </div>
        </div>
        ${
          goalPreview?.activity_bridge
            ? `<div class="activity-bridge-card stack" data-activity-bridge>
                 <div class="row tiny" style="font-weight:700;color:var(--accent-strong)">
                   ${icons.steps(15)}<span>Мост к цели через движение</span>
                 </div>
                 <p class="tiny">${escapeHtml(goalPreview.activity_bridge.text)}</p>
                 <div class="tiny muted tnum">
                   Ориентир: ${escapeHtml(formatRuRange(goalPreview.activity_bridge.suggested_steps_min, goalPreview.activity_bridge.suggested_steps_max))} шагов · ${goalPreview.activity_bridge.suggested_workouts_per_week} трен./нед · ~${goalPreview.activity_bridge.projected_months} мес.
                 </div>
                 <button type="button" class="btn sm secondary wrap-btn" id="apply-activity-bridge-btn"
                   data-bridge-steps-min="${goalPreview.activity_bridge.suggested_steps_min}"
                   data-bridge-steps-max="${goalPreview.activity_bridge.suggested_steps_max}">
                   Применить с шагами и залом
                 </button>
               </div>`
            : ""
        }
        <div class="row wrap-gap">
          <button class="btn" type="submit">${ru.save}</button>
          <button class="btn secondary" type="button" id="calc-mifflin-btn">${icons.sparkle(15)}<span>Рассчитать нормы</span></button>
        </div>
      </form>

      <!-- Nutrition & Step Targets -->
      <form class="card span-6 stack" id="settings-form">
        <h3>Дневные нормы</h3>
        <div class="row-grid-2">
          <label class="field-label"><span>Калории</span><input class="field tnum" name="kcal_target" inputmode="numeric" value="${s.kcal_target}" /></label>
          <label class="field-label"><span>Поддержка, ккал</span><input class="field tnum" name="maintenance_kcal" inputmode="numeric" value="${s.maintenance_kcal}" /></label>
        </div>
        <div class="row-grid-3">
          <label class="field-label"><span>Белки, г</span><input class="field tnum" name="protein_g" inputmode="numeric" value="${s.protein_g}" /></label>
          <label class="field-label"><span>Жиры, г</span><input class="field tnum" name="fat_g" inputmode="numeric" value="${s.fat_g}" /></label>
          <label class="field-label"><span>Углеводы, г</span><input class="field tnum" name="carbs_g" inputmode="numeric" value="${s.carbs_g}" /></label>
        </div>
        <div class="row-grid-3">
          <label class="field-label"><span>Шаги от</span><input class="field tnum" name="steps_goal_min" inputmode="numeric" value="${s.steps_goal_min}" /></label>
          <label class="field-label"><span>Шаги до</span><input class="field tnum" name="steps_goal_max" inputmode="numeric" value="${s.steps_goal_max}" /></label>
          ${s.module_water !== false ? `<label class="field-label"><span>Вода, мл</span><input class="field tnum" name="water_goal_ml" inputmode="numeric" value="${s.water_goal_ml ?? 2000}" /></label>` : `<input type="hidden" name="water_goal_ml" value="${s.water_goal_ml ?? 2000}" />`}
        </div>
        <div class="row-grid-2">
          <label class="field-label"><span>Оформление</span>
            <select class="field" name="theme">
              ${opt("light", "Светлая тема", s.theme || "light")}
              ${opt("dark", "Тёмная тема", s.theme || "light")}
              ${opt("auto", "Как в системе", s.theme || "light")}
            </select>
          </label>
          <label class="field-label"><span>Начало нового дня (от сна ко сну)</span>
            <select class="field" name="day_cutoff">
              ${(() => {
                const cur = `${s.day_cutoff_hour ?? 0}:${s.day_cutoff_min ?? 0}`;
                return [
                  ["0:0", "00:00 (обычный день)"],
                  ["2:0", "02:00"],
                  ["3:0", "03:00"],
                  ["3:30", "03:30"],
                  ["4:0", "04:00"],
                  ["4:30", "04:30"],
                  ["5:0", "05:00"],
                  ["5:30", "05:30"],
                  ["6:0", "06:00"],
                  ["7:0", "07:00"],
                  ["8:0", "08:00"],
                ]
                  .map(([v, label]) => opt(v, label, cur))
                  .join("");
              })()}
            </select>
          </label>
        </div>
        <p class="muted tiny" style="margin-top:-6px">Еда после полуночи до этого часа засчитывается в текущий день бодрствования.</p>
        ${toggleRow("holiday_mode", ru.holiday, "Считает день по норме поддержки без давления", Boolean(s.holiday_mode))}
        <button class="btn" type="submit">${ru.save}</button>
      </form>

      <!-- Switchable Modules (auto-saved on toggle) -->
      <form class="card span-12 stack" id="modules-form">
        <div class="spread wrap-gap">
          <div>
            <h3>Модули приложения</h3>
            <p class="muted">Сохраняется сразу при переключении - оставь только то, что нужно.</p>
          </div>
        </div>
        <div class="modules-grid">
          ${toggleRow("module_workouts", "Тренировки и план движения", "Если выключить, вкладка скроется и планы не будут строиться", Boolean(s.module_workouts))}
          ${toggleRow("module_coach", "Коуч", "Короткие подсказки по остаткам БЖУ и самочувствию", Boolean(s.module_coach))}
          ${toggleRow("coach_manual_only", "Обновлять коуча только по кнопке", "Совет сохраняется на день и не меняется сам", Boolean(s.coach_manual_only))}
          ${toggleRow("module_missions", "Миссии и серии", "Серия еды, белка, шагов и значки", Boolean(s.module_missions))}
          ${toggleRow("module_water", "Трекер воды", "Быстрые кнопки +200 / +350 / +500 мл", Boolean(s.module_water))}
          ${toggleRow("module_cycle", "Календарь цикла", "Учитывает аппетит, воду и энергию в разные дни", Boolean(s.module_cycle))}
          ${toggleRow("module_medical", "Медпоказатели и анализы", "По умолчанию выключен для простоты", Boolean(s.module_medical))}
          ${toggleRow("advice_voice", ru.voiceTips, "Если выключено, озвучка не запускается", Boolean(s.advice_voice))}
        </div>
      </form>

      <!-- Diet, Equipment & Preferences -->
      <form class="card span-6 stack" id="health-form">
        <h3>${ru.healthProfile}</h3>
        <div class="row-grid-2">
          <label class="field-label"><span>Инвентарь</span>
            <select class="field" name="equipment">
              ${opt("walking_only", "Только ходьба", p.equipment || "walking_only")}
              ${opt("home_bodyweight", "Ходьба + свой вес дома", p.equipment || "walking_only")}
              ${opt("home_gear", "Домашний инвентарь", p.equipment || "walking_only")}
              ${opt("gym", "Тренажёрный зал", p.equipment || "walking_only")}
            </select>
          </label>
          <label class="field-label"><span>Темп</span>
            <select class="field" name="preferred_pace">
              ${opt("gentle", "Лайт — восстановление / обострение", p.preferred_pace || "gentle")}
              ${opt("moderate", "Рабочий — обычный темп к цели", p.preferred_pace || "gentle")}
              ${opt("steady", "На максимум — плотная работа на результат", p.preferred_pace || "gentle")}
            </select>
          </label>
        </div>
        <div class="row-grid-2">
          <label class="field-label"><span>Подготовка</span>
            <select class="field" name="fitness_level">
              ${opt("beginner", "Новичок", p.fitness_level || "beginner")}
              ${opt("intermediate", "Средний", p.fitness_level || "beginner")}
              ${opt("advanced", "Опытный", p.fitness_level || "beginner")}
            </select>
          </label>
          <label class="field-label"><span>Площадка для тренировок</span>
            <select class="field" id="training-venue-select" name="training_venue">
              ${opt("outdoor", "Улица", s.training_venue || "mixed")}
              ${opt("home", "Дом", s.training_venue || "mixed")}
              ${opt("gym", "Зал", s.training_venue || "mixed")}
              ${opt("mixed", "Смешанно", s.training_venue || "mixed")}
            </select>
          </label>
        </div>
        <label class="field-label"><span>Фокус цели</span>
          <select class="field" name="training_focus">
            ${opt("full_body", "Всё тело и рельеф", p.training_focus || "full_body")}
            ${opt("glutes_legs", "Ягодицы и ноги", p.training_focus || "full_body")}
            ${opt("chest_arms", "Грудь, плечи и руки", p.training_focus || "full_body")}
            ${opt("back_posture", "Спина и осанка", p.training_focus || "full_body")}
            ${opt("core_fatloss", "Живот и жиросжигание", p.training_focus || "full_body")}
            ${opt("martial_arts", "Единоборства и ОФП", p.training_focus || "full_body")}
          </select>
        </label>
        <div class="row wrap-gap" style="align-items:flex-end">
          <label class="field-label" style="flex:1;min-width:160px"><span>Город для погоды</span>
            <input class="field" id="weather-city-input" placeholder="Например: Ереван" value="${escapeHtml(s.weather_city || "")}" />
          </label>
          <button type="button" class="btn sm secondary" id="weather-city-save-btn">Найти город</button>
          <button type="button" class="btn sm ghost" id="weather-geo-btn">По геолокации</button>
        </div>
        <label class="field-label"><span>Аллергии и непереносимости</span><input class="field" name="allergies" value="${escapeHtml(p.allergies || "")}" placeholder="лактоза, орехи, глютен…" /></label>
        <label class="field-label"><span>Нелюбимые продукты</span><input class="field" name="disliked_foods" value="${escapeHtml(p.disliked_foods || "")}" placeholder="не советовать в рекомендациях" /></label>
        <label class="field-label"><span>Любимые / базовые продукты</span><input class="field" name="favorite_foods" value="${escapeHtml(p.favorite_foods || "")}" placeholder="творог, гречка, индейка…" /></label>
        <label class="field-label"><span>Предпочтительные кухни</span><input class="field" name="preferred_cuisines" value="${escapeHtml(p.preferred_cuisines || p.dietary_notes || "")}" placeholder="домашняя, армянская, грузинская…" /></label>
        <label class="field-label"><span>Травмы / ограничения</span><input class="field" name="injuries" value="${escapeHtml(p.injuries || "")}" placeholder="колени, поясница, плечо…" /></label>
        ${
          !s.module_medical && medGuidance && medGuidance.profiles.length
            ? `<div class="row wrap-gap" style="margin-top:-4px">
                 ${medGuidance.profiles
                   .map(
                     (r) =>
                       `<span class="status-pill ok" title="${escapeHtml(r.summary)}">Учтено в плане: ${escapeHtml(r.label.toLowerCase())}</span>`,
                   )
                   .join("")}
               </div>`
            : ""
        }
        <label class="field-label"><span>Заметки к режиму</span><textarea class="field" name="constraints_notes" rows="2" placeholder="Например: карате пн/ср/пт, предпочитаю короткие тренировки…">${escapeHtml(p.constraints_notes || "")}</textarea></label>
        <button class="btn" type="submit">${ru.save}</button>
      </form>

      <!-- Optional Medical Markers Block -->
      <section class="card span-6 stack">
        <div class="spread">
          <h3 class="row">${icons.shield(18)}<span>${ru.medicalTitle}</span></h3>
          <span class="status-pill ${s.module_medical ? "ok" : ""}">${s.module_medical ? "Включён" : "Выключен"}</span>
        </div>
        ${
          s.module_medical
            ? `
              <form id="med-conditions-form" class="stack">
                <label class="field-label">
                  <span>Состояния, препараты и важные особенности</span>
                  <textarea class="field" name="medical_conditions" rows="4" placeholder="Например: особенности ЖКТ, давление, дефицит железа…">${escapeHtml(p.medical_conditions || "")}</textarea>
                </label>
                <label class="row tiny">
                  <input type="checkbox" name="delete_lab_source" ${p.delete_lab_source !== false ? "checked" : ""} />
                  <span>Удалять исходное фото анализов сразу после распознавания</span>
                </label>
                <button class="btn sm secondary" type="submit">Сохранить заметки</button>
              </form>

              ${
                medGuidance && medGuidance.profiles.length
                  ? `<div class="med-rules-box stack">
                       <strong class="tiny">Активные защитные правила SmartCal</strong>
                       <div class="row wrap-gap">
                         ${medGuidance.profiles
                           .map(
                             (r) =>
                               `<span class="status-pill ${r.flare ? "warn-pill" : "ok"}" title="${escapeHtml(r.summary)}">${escapeHtml(r.label)}${r.flare ? " · обострение" : ""}</span>`,
                           )
                           .join("")}
                       </div>
                       <p class="muted tiny">Эти правила автоматически учитываются в советах коуча, подборках добора белка и фильтре тренировок, независимо от модели ИИ.</p>
                     </div>`
                  : ""
              }

              <div class="row wrap-gap">
                <button type="button" class="btn sm" id="lab-upload-btn">${icons.gallery(16)}<span>Загрузить бланк (фото / PDF)</span></button>
                <button type="button" class="btn sm secondary" id="lab-add-manual-btn">+ Ввести вручную</button>
                <input id="lab-file-input" class="visually-hidden" type="file" accept="image/*,application/pdf,.pdf" />
              </div>

              ${
                state.labDraft
                  ? `<div class="lab-draft-box stack">
                       <strong>Проверь показатели перед сохранением</strong>
                       <div class="lab-table">
                         ${state.labDraft
                           .map(
                             (m, idx) => `
                             <div class="lab-row">
                               <label class="field-label"><span>Показатель</span><input class="field sm-f" data-lab-field="name" data-lab-idx="${idx}" value="${escapeHtml(m.name || "")}" placeholder="Ферритин" /></label>
                               <label class="field-label"><span>Значение</span><input class="field sm-f" data-lab-field="value" data-lab-idx="${idx}" value="${escapeHtml(m.value || "")}" placeholder="45" /></label>
                               <label class="field-label"><span>Единицы</span><input class="field sm-f" data-lab-field="unit" data-lab-idx="${idx}" value="${escapeHtml(m.unit || "")}" placeholder="мкг/л" /></label>
                               <label class="field-label"><span>Дата</span><input class="field sm-f" data-lab-field="measured_at" data-lab-idx="${idx}" value="${escapeHtml(m.measured_at || today)}" type="date" /></label>
                               <label class="field-label"><span>Статус</span><select class="field sm-f" data-lab-field="status" data-lab-idx="${idx}">
                                 ${opt("normal", "Норма", m.status)}${opt("low", "Ниже", m.status)}${opt("high", "Выше", m.status)}${opt("attention", "Внимание", m.status)}
                               </select></label>
                               <button type="button" class="icon-btn danger-ghost" data-lab-remove="${idx}" aria-label="Убрать строку">${icons.close(15)}</button>
                             </div>`,
                           )
                           .join("")}
                       </div>
                       <div class="row wrap-gap">
                         <button type="button" class="btn sm" id="lab-confirm-save-btn">Подтвердить и сохранить</button>
                         <button type="button" class="btn sm ghost" id="lab-cancel-btn">Отмена</button>
                       </div>
                     </div>`
                  : ""
              }

              ${
                state.medicalMarkers.length
                  ? `<div class="markers-list">
                       ${state.medicalMarkers
                         .map(
                           (m) => `
                           <div class="marker-row">
                             <div>
                               <strong>${escapeHtml(m.name)}</strong>
                               <div class="muted tiny tnum">${escapeHtml(m.value)} ${escapeHtml(m.unit)} · ${escapeHtml(m.measured_at)}${m.reference_range ? ` · норма ${escapeHtml(m.reference_range)}` : ""}</div>
                             </div>
                             <div class="row">
                               <span class="status-pill ${m.status === "normal" ? "ok" : "warn-pill"}">${escapeHtml(markerStatusLabel[m.status] || "Норма")}</span>
                               <button type="button" class="icon-btn danger-ghost" data-del-marker="${m.id}" aria-label="Удалить">${icons.trash(15)}</button>
                             </div>
                           </div>`,
                         )
                         .join("")}
                     </div>`
                  : `<p class="muted tiny">Подтверждённых показателей пока нет.</p>`
              }
              <p class="medical-disclaimer">${ru.medicalDisclaimer}</p>
            `
            : `<p class="muted">Включи тумблер «Медпоказатели и анализы» в блоке модулей выше, чтобы SmartCal учитывал историю здоровья и анализы (например, низкий ферритин, ЖКТ, суставы, усталость) при расчёте калорий, БЖУ, воды, шагов и тренировок.</p>`
        }
      </section>

      <!-- Activity Import & Phone Integration -->
      <section class="card span-12 stack">
        <div class="spread wrap-gap">
          <h3>Импорт активности и сна</h3>
          <label class="btn sm secondary">
            <input id="activity-screenshot-input" class="visually-hidden" type="file" accept="image/*" />
            ${icons.gallery(16)}<span>Скриншот из галереи</span>
          </label>
        </div>
        ${
          state.activityDraft
            ? `<form id="activity-confirm-form" class="lab-draft-box stack">
                 <strong>Проверь данные перед сохранением</strong>
                 <div class="row-grid-3">
                   <label class="field-label"><span>Дата</span><input class="field sm-f" type="date" name="date" value="${escapeHtml(state.activityDraft.date || today)}" /></label>
                   <label class="field-label"><span>Шаги</span><input class="field sm-f tnum" name="steps" inputmode="numeric" value="${state.activityDraft.steps ?? ""}" /></label>
                   <label class="field-label"><span>Актив. мин</span><input class="field sm-f tnum" name="active_minutes" inputmode="numeric" value="${state.activityDraft.active_minutes ?? ""}" /></label>
                   <label class="field-label"><span>Пульс покоя</span><input class="field sm-f tnum" name="resting_hr" inputmode="numeric" value="${state.activityDraft.resting_hr ?? ""}" /></label>
                   <label class="field-label"><span>Стресс (0-100)</span><input class="field sm-f tnum" name="stress_score" inputmode="numeric" value="${state.activityDraft.stress_score ?? ""}" /></label>
                   <label class="field-label"><span>Сон, мин</span><input class="field sm-f tnum" name="sleep_minutes" inputmode="numeric" value="${state.activityDraft.sleep_minutes ?? ""}" /></label>
                   <label class="field-label"><span>Качество (1-5)</span><input class="field sm-f tnum" name="sleep_quality" inputmode="numeric" value="${state.activityDraft.sleep_quality ?? ""}" /></label>
                 </div>
                 ${state.activityDraft.notes ? `<p class="muted tiny">${escapeHtml(state.activityDraft.notes)}</p>` : ""}
                 <div class="row wrap-gap">
                   <button type="submit" class="btn sm">Сохранить в день</button>
                   <button type="button" class="btn sm ghost" id="activity-draft-cancel">Отмена</button>
                 </div>
               </form>`
            : ""
        }
        <details class="rules-accordion">
          <summary>Интеграция с телефоном (автоматическая отправка)</summary>
          <div class="stack" style="margin-top:10px;gap:8px">
            <p class="muted tiny">Персональный токен привязан только к твоему аккаунту. Отправляй POST-запрос на <code>/api/sync/activity</code> с заголовком <code>Authorization: Bearer &lt;токен&gt;</code>.</p>
            <div class="row wrap-gap">
              <button type="button" class="btn sm" id="sync-token-generate-btn">Выпустить / обновить токен</button>
              ${state.syncTokenRaw ? `<code class="tiny" style="word-break:break-all;padding:6px 8px;background:var(--bg-soft);border-radius:8px">${escapeHtml(state.syncTokenRaw)}</code>` : ""}
            </div>
            <pre class="tiny" style="background:var(--bg-soft);padding:10px;border-radius:10px;overflow:auto;margin:0">{"steps": 8200, "active_minutes": 38, "resting_hr": 61, "stress_score": 35, "sleep_minutes": 420, "sleep_quality": 4}</pre>
            <p class="muted tiny"><strong>iOS «Быстрые команды»:</strong> получи шаги/сон за день из приложения «Здоровье», добавь действие «Получить содержимое URL» (POST JSON с заголовком Authorization).</p>
            <p class="muted tiny"><strong>Android MacroDroid / Tasker:</strong> читай данные из Health Connect и отправляй HTTP POST с тем же заголовком и телом JSON.</p>
            ${
              s.device_preset === "ticwatch_mobvoi"
                ? `<div class="adaptation-pill tiny" style="display:grid;gap:4px">
                     <span>Профиль часов: TicWatch Pro 3 Ultra → Mobvoi Health → Health Connect → Sleep as Android.</span>
                     <span><strong>Sleep as Android → Settings → Services → Automation → Webhooks:</strong> <code style="word-break:break-all">https://smartcal.vkvstudio.com/api/sync/activity?token=${state.syncTokenRaw ? escapeHtml(state.syncTokenRaw) : "&lt;токен&gt;"}</code></span>
                   </div>`
                : ""
            }
          </div>
        </details>
        <details class="rules-accordion">
          <summary>Тихие уведомления (Web Push, по желанию)</summary>
          <div class="stack" style="margin-top:10px;gap:8px">
            <p class="muted tiny">По умолчанию выключены. Максимум 3 напоминания в сутки с интервалом не меньше 2,5 часов и обязательными тихими часами.</p>
            <div class="row-grid-2">
              <label class="field-label"><span>Тихо с</span><input class="field sm-f tnum" type="time" name="quiet_from" id="push-quiet-from" value="${escapeHtml(s.quiet_from || "22:00")}" /></label>
              <label class="field-label"><span>Тихо до</span><input class="field sm-f tnum" type="time" name="quiet_to" id="push-quiet-to" value="${escapeHtml(s.quiet_to || "09:00")}" /></label>
            </div>
            <div class="row wrap-gap">
              <span class="status-pill ${s.push_enabled ? "ok" : ""}">${s.push_enabled ? "Включены" : "Выключены"}</span>
              <span class="muted tiny">На iPhone/iPad уведомления работают только после установки: Поделиться → На экран «Домой».</span>
            </div>
          </div>
        </details>
      </section>

      <!-- Account, Cleanup & Export -->
      <section class="card span-6 stack">
        <h3>Удалить записи за даты</h3>
        <p class="muted">Аккуратно удаляет записи еды, воды, шагов, веса и самочувствия только за выбранные дни.</p>
        <form id="cleanup-form" class="stack">
          <div class="row-grid-2">
            <label class="field-label"><span>С даты</span><input class="field" type="date" name="from" value="${today}" max="${today}" /></label>
            <label class="field-label"><span>По дату</span><input class="field" type="date" name="to" value="${today}" max="${today}" /></label>
          </div>
          <button class="btn sm danger-outline" id="cleanup-submit-btn" type="submit">${icons.trash(15)}<span>Удалить выбранные дни</span></button>
        </form>
      </section>

      <form class="card span-6 stack" id="password-form">
        <h3>Аккаунт (@${escapeHtml(u.username)})</h3>
        <input class="visually-hidden" type="text" name="username" autocomplete="username" value="${escapeHtml(u.username)}" tabindex="-1" aria-hidden="true" />
        <label class="field-label"><span>${ru.currentPassword}</span><input class="field" type="password" name="current_pin" autocomplete="current-password" maxlength="${PASSWORD_MAX_LENGTH}" spellcheck="false" /></label>
        <label class="field-label"><span>${ru.newPassword}</span><input class="field" type="password" name="next_pin" autocomplete="new-password" maxlength="${PASSWORD_MAX_LENGTH}" spellcheck="false" /></label>
        <button class="btn" type="submit">${ru.changePassword}</button>
        ${
          !state.installStandalone
            ? `<button class="btn sm secondary block" id="profile-install-btn" type="button">${icons.smartphone(16)}<span>Установить на экран «Домой»</span></button>`
            : ""
        }
        <div class="row wrap-gap">
          <button class="btn sm secondary" id="export-json" type="button">${icons.download(15)}<span>${ru.exportJson}</span></button>
          <button class="btn sm secondary" id="export-csv" type="button">${icons.download(15)}<span>${ru.exportCsv}</span></button>
          <button class="btn sm ghost" id="logout" type="button">${ru.logout}</button>
        </div>
      </form>
    </div>
  `;
}
