import { escapeHtml } from "../format";
import { icons } from "../icons";
import { imageTypeLabel, mealTypeLabel, ru } from "../i18n/ru";
import { findExerciseById, findExerciseByTitle, getExerciseImage } from "../../shared/exercises";
import { suggestTopUps } from "../../shared/foods";
import { analyzeMedicalProfile } from "../../shared/medical-rules";
import { roundTotals, sumItems } from "../../shared/nutrition";
import { gramsField, kbjuLine, sourceBadge } from "./today";

export const PRE_PHOTO_CHIPS = [
  "без кожи",
  "без масла / сухая сковорода",
  "с маслом ½ ч. л.",
  "с маслом 1 ч. л.",
  "постное / без жира",
  "жирное",
  "творог 1,5%",
  "творог 5%",
  "стандартная упаковка (1 шт.)",
  "половина порции",
  "это остатки",
  "напиток без сахара",
];

export type SheetType = "photo" | "text" | "voice" | "review" | "favorites" | "boosters" | "exercise" | "coach_chat" | null;

export function sheetView(state: {
  sheet: SheetType;
  draft: any;
  mealType: string;
  photoMode: "auto" | "plate" | "label";
  photoComment: string;
  photoPreviewUrl: string | null;
  selectedChips: string[];
  textValue: string;
  recalcText: string;
  listening: boolean;
  aiBusyLabel: string | null;
  favorites: any[];
  summary: any;
  healthProfile: any;
  settings?: any;
  userSex?: string | null;
  venueTheme?: "gym" | "home" | "outdoor" | "mixed" | null;
  exerciseRef?: { exerciseId?: string; title?: string; weekStart?: string; dayIndex?: number; itemId?: string } | null;
  variantSeed?: number;
  fractionPct: number;
  coachMessages?: any[];
  coachChatLoading?: boolean;
  coachListening?: boolean;
  coachDraftInput?: string;
  coachPhotoPreviewUrl?: string | null;
}) {
  const venueKey =
    state.venueTheme && ["gym", "home", "outdoor", "mixed"].includes(state.venueTheme) ? state.venueTheme : null;
  const venueClass = venueKey ? ` venue-theme-${venueKey}` : "";

  if (state.aiBusyLabel) {
    const isWorkoutBusy = /трениров|план|движени/i.test(state.aiBusyLabel);
    return `
      <div class="ai-overlay${venueClass}" role="status" aria-live="polite">
        <div class="ai-overlay-card">
          ${
            isWorkoutBusy
              ? `<div class="ai-workout-frame" aria-hidden="true">
                   <svg class="ai-workout-svg" viewBox="0 0 80 80" width="80" height="80" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                     <circle cx="40" cy="40" r="33" stroke-dasharray="12 8" opacity="0.35"></circle>
                     <line x1="20" y1="40" x2="60" y2="40"></line>
                     <rect x="14" y="30" width="6" height="20" rx="2"></rect>
                     <rect x="8" y="34" width="6" height="12" rx="2"></rect>
                     <rect x="60" y="30" width="6" height="20" rx="2"></rect>
                     <rect x="66" y="34" width="6" height="12" rx="2"></rect>
                   </svg>
                 </div>`
              : `<div class="ai-scan-frame">
                   <img src="/visuals/ai-scanning.webp" alt="" width="200" height="200" class="ai-scan-img" />
                   <div class="ai-scan-beam"></div>
                 </div>`
          }
          <h3>${escapeHtml(state.aiBusyLabel)}</h3>
          <p class="muted">Обычно это занимает пару секунд.</p>
          <div class="skel-stack">
            <div class="skel skel-lg"></div>
            <div class="skel skel-md"></div>
          </div>
        </div>
      </div>`;
  }

  if (!state.sheet) return "";
  if (state.sheet === "review") return reviewSheet(state);
  if (state.sheet === "favorites") return favoritesSheet(state.favorites);
  if (state.sheet === "boosters") return boostersSheet(state.summary, state.healthProfile, state.settings);
  if (state.sheet === "exercise") {
    return exerciseSheet(state.exerciseRef, state.healthProfile, state.settings, state.userSex, state.variantSeed, venueKey);
  }
  if (state.sheet === "coach_chat") {
    return coachChatSheet({
      messages: state.coachMessages || [],
      loading: Boolean(state.coachChatLoading),
      listening: Boolean(state.coachListening),
      draftInput: state.coachDraftInput || "",
      photoPreviewUrl: state.coachPhotoPreviewUrl || null,
      ttsOn: Boolean(state.settings?.advice_voice),
      venueClass,
    });
  }

  if (state.sheet === "photo") {
    return `
      <div class="sheet" data-close-sheet>
        <div class="card stack sheet-card" data-sheet-card>
          <div class="spread">
            <h3>${ru.photoSheetTitle}</h3>
            <button type="button" class="icon-btn" data-close-sheet aria-label="Закрыть">${icons.close(18)}</button>
          </div>
          <div class="mode-chips">
            <button type="button" class="chip ${state.photoMode === "auto" ? "on" : ""}" data-photo-mode="auto">${ru.photoModeAuto}</button>
            <button type="button" class="chip ${state.photoMode === "plate" ? "on" : ""}" data-photo-mode="plate">${ru.photoModePlate}</button>
            <button type="button" class="chip ${state.photoMode === "label" ? "on" : ""}" data-photo-mode="label">${ru.photoModeLabel}</button>
          </div>

          ${
            state.photoPreviewUrl
              ? `
                <div class="photo-preview-box">
                  <img src="${state.photoPreviewUrl}" alt="Выбранное фото еды" class="photo-preview-img" />
                  <button type="button" class="chip preview-change-btn" id="photo-clear-btn">Выбрать другое</button>
                </div>
                <label class="field-label">
                  <span>Уточнение до разбора (необязательно)</span>
                  <div class="row">
                    <textarea class="field" id="photo-comment" rows="2" placeholder="${ru.preCommentPlaceholder}">${escapeHtml(state.photoComment)}</textarea>
                    <button type="button" class="icon-btn" id="photo-voice-btn" aria-label="Продиктовать уточнение">${icons.mic(18)}</button>
                  </div>
                </label>
                <div class="chip-wrap">
                  ${PRE_PHOTO_CHIPS.map(
                    (chip) =>
                      `<button type="button" class="chip sm-chip ${state.selectedChips.includes(chip) ? "on" : ""}" data-pre-chip="${escapeHtml(chip)}">${escapeHtml(chip)}</button>`,
                  ).join("")}
                </div>
                <div class="photo-go-actions">
                  <button type="button" class="btn block" id="photo-analyze-btn" ${state.aiBusyLabel ? "disabled" : ""}>${icons.sparkle(16)}<span>${ru.analyzeNow}</span></button>
                  <button type="button" class="btn secondary block" id="photo-quick-btn" ${state.aiBusyLabel ? "disabled" : ""}>${ru.analyzeQuick}</button>
                </div>
              `
              : `
                <p class="muted">${ru.photoPickHint}</p>
                <div class="photo-actions">
                  <button class="btn" type="button" id="photo-gallery-btn">${icons.gallery(18)}<span>${ru.fromGallery}</span></button>
                  <button class="btn secondary" type="button" id="photo-camera-btn">${icons.camera(18)}<span>${ru.takePhoto}</span></button>
                </div>
                <p class="muted tiny">${ru.pasteHint}</p>
              `
          }
          <input id="photo-camera" class="visually-hidden" type="file" accept="image/*" capture="environment" />
          <input id="photo-gallery" class="visually-hidden" type="file" accept="image/*" />
          <button type="button" class="btn ghost" data-close-sheet>${ru.cancel}</button>
        </div>
      </div>`;
  }

  return `
    <div class="sheet" data-close-sheet>
      <div class="card stack sheet-card" data-sheet-card>
        <div class="spread">
          <h3>${state.sheet === "voice" ? "Скажи, что съедено" : "Напиши, что съедено"}</h3>
          <button type="button" class="icon-btn" data-close-sheet aria-label="Закрыть">${icons.close(18)}</button>
        </div>
        <textarea class="field" id="text-value" rows="4" placeholder="Например: 2 пшеничных хлебца, 35 г постного карбонада, 25 г моцареллы и чёрный чай без сахара">${escapeHtml(state.textValue)}</textarea>
        ${state.sheet === "voice" ? `<button type="button" class="btn secondary ${state.listening ? "listening-pulse" : ""}" id="listen">${icons.mic(18)}<span>${state.listening ? ru.listening : "Говорить"}</span></button>` : ""}
        <button type="button" class="btn" id="text-go">${ru.analyze}</button>
        <button type="button" class="btn ghost" data-close-sheet>${ru.cancel}</button>
      </div>
    </div>`;
}

function reviewSheet(state: {
  draft: any;
  mealType: string;
  recalcText: string;
  listening: boolean;
  fractionPct: number;
}) {
  const d = state.draft;
  if (!d) return "";
  const badge = d.image_type ? imageTypeLabel[d.image_type] || "" : "";
  const totals = roundTotals(sumItems(d.items || []));
  const oilItem = (d.items || []).find((it: any) => /масло растительное/i.test(it.name || ""));
  const oilState = !oilItem ? "none" : oilItem.grams <= 3.5 ? "0.5" : "1";
  const questions: string[] = Array.isArray(d.clarification_questions) && d.clarification_questions.length
    ? d.clarification_questions
    : d.clarification_question
      ? [d.clarification_question]
      : [];

  return `
    <div class="sheet" data-close-sheet>
      <div class="card stack sheet-card" data-sheet-card>
        <div class="spread">
          <h3>${ru.review}</h3>
          <div class="row">
            ${badge ? `<span class="source-badge">${escapeHtml(badge)}</span>` : ""}
            <button type="button" class="icon-btn" data-close-sheet aria-label="Закрыть">${icons.close(18)}</button>
          </div>
        </div>
        ${d.demo ? `<div class="banner">${ru.demoBanner}</div>` : ""}
        ${d.meal_guess ? `<p class="draft-guess">${escapeHtml(d.meal_guess)}</p>` : ""}
        ${questions.length ? `<div class="clarify-box">${questions.map((q) => `<div>• ${escapeHtml(q)}</div>`).join("")}</div>` : ""}

        <label class="field-label">
          <span>Приём пищи</span>
          <select class="field" id="meal-type">
            ${["breakfast", "second_breakfast", "lunch", "dinner", "snack"]
              .map((t) => `<option value="${t}" ${state.mealType === t ? "selected" : ""}>${mealTypeLabel[t]}</option>`)
              .join("")}
          </select>
        </label>

        <!-- Fast Text/Voice Recalc WITHOUT re-sending photo -->
        <div class="recalc-box stack">
          <span class="field-caption">Быстрая правка текстом (без повторной отправки фото)</span>
          <div class="row">
            <input class="field" id="recalc-input" value="${escapeHtml(state.recalcText)}" placeholder="${ru.recalcPlaceholder}" />
            <button type="button" class="icon-btn" id="recalc-voice-btn" aria-label="Продиктовать правку">${icons.mic(18)}</button>
          </div>
          <div class="oil-grid-3">
            <button type="button" class="chip sm-chip ${oilState === "none" ? "on" : ""}" aria-pressed="${oilState === "none"}" data-oil-action="none">Без масла</button>
            <button type="button" class="chip sm-chip ${oilState === "0.5" ? "on" : ""}" aria-pressed="${oilState === "0.5"}" data-oil-action="0.5">${icons.oil(13)}<span>+½ ч. л.</span></button>
            <button type="button" class="chip sm-chip ${oilState === "1" ? "on" : ""}" aria-pressed="${oilState === "1"}" data-oil-action="1">${icons.oil(13)}<span>+1 ч. л.</span></button>
          </div>
          <button type="button" class="btn sm secondary" id="recalc-go-btn">${icons.refresh(15)}<span>${ru.recalcBtn}</span></button>
        </div>

        <!-- Eaten Fraction Selector -->
        <div class="spread wrap-gap">
          <span class="field-caption">Сколько съедено:</span>
          <div class="segmented sm-seg">
            ${[100, 75, 50, 25]
              .map((p) => `<button type="button" class="${state.fractionPct === p ? "on" : ""}" data-fraction="${p}">${p}%</button>`)
              .join("")}
          </div>
        </div>

        <div class="draft-items">
          ${(d.items || [])
            .map((item: any, i: number) => {
              const isMeatOrCheese = /свин|ветчин|карбонад|куриц|курин|индейк|мяс|сыр|моцарелл|рыб|сметан/i.test(item.name || "");
              const isCottage = /творог/i.test(item.name || "");
              const isEgg = /яйц|омлет/i.test(item.name || "");
              return `
                <div class="draft-item">
                  <div class="draft-item-row">
                    <div class="draft-item-main">
                      <textarea class="field auto-resize" rows="1" data-draft-name="${i}">${escapeHtml(item.name)}</textarea>
                      <div class="muted item-meta tnum" data-draft-macros="${i}">${kbjuLine(item)} ${sourceBadge(item.source)}</div>
                      ${item.kcal_warning ? `<div class="warn">${ru.labelKcalWarning}</div>` : ""}
                    </div>
                    <div class="row item-actions">
                      ${gramsField(`data-draft-grams="${i}"`, item.grams)}
                      <button type="button" class="icon-btn danger-ghost" data-draft-del="${i}" aria-label="Убрать позицию">${icons.close(16)}</button>
                    </div>
                  </div>
                  ${
                    isCottage
                      ? `<div class="chip-wrap variant-row">
                           ${["0", "1.5", "5", "9"]
                             .map((v) => `<button type="button" class="chip tiny-chip ${item.variant === v ? "on" : ""}" data-variant-idx="${i}" data-variant="${v}">${v.replace(".", ",")}%</button>`)
                             .join("")}
                         </div>`
                      : isEgg
                        ? `<div class="chip-wrap variant-row">
                             <button type="button" class="chip tiny-chip ${item.variant === "s2" ? "on" : ""}" data-variant-idx="${i}" data-variant="s2">С2 (43 г)</button>
                             <button type="button" class="chip tiny-chip ${item.variant === "s1" ? "on" : ""}" data-variant-idx="${i}" data-variant="s1">С1 (52 г)</button>
                             <button type="button" class="chip tiny-chip ${item.variant === "s0" ? "on" : ""}" data-variant-idx="${i}" data-variant="s0">С0 (62 г)</button>
                           </div>`
                        : isMeatOrCheese
                          ? `<div class="chip-wrap variant-row">
                               <button type="button" class="chip tiny-chip ${item.variant === "lean" ? "on" : ""}" aria-pressed="${item.variant === "lean"}" data-variant-idx="${i}" data-variant="lean">Постное</button>
                               <button type="button" class="chip tiny-chip ${item.variant === "medium" ? "on" : ""}" aria-pressed="${item.variant === "medium"}" data-variant-idx="${i}" data-variant="medium">Среднее</button>
                               <button type="button" class="chip tiny-chip ${item.variant === "fatty" ? "on" : ""}" aria-pressed="${item.variant === "fatty"}" data-variant-idx="${i}" data-variant="fatty">Жирное</button>
                             </div>`
                          : ""
                  }
                </div>`;
            })
            .join("")}
        </div>

        <div class="sheet-sticky-footer">
          <div class="draft-total-bar">
            <span>Итого</span>
            <strong class="tnum" data-draft-total>${kbjuLine(totals)}</strong>
          </div>
          <button type="button" class="btn block" id="save-draft">${ru.save}</button>
        </div>
        <button type="button" class="btn ghost" data-close-sheet>${ru.cancel}</button>
      </div>
    </div>`;
}

function favoritesSheet(favorites: any[]) {
  return `
    <div class="sheet" data-close-sheet>
      <div class="card stack sheet-card" data-sheet-card>
        <div class="spread">
          <h3>Частые и избранное</h3>
          <button type="button" class="icon-btn" data-close-sheet aria-label="Закрыть">${icons.close(18)}</button>
        </div>
        <p class="muted">Добавляется в дневник сразу, без ожидания.</p>
        ${
          favorites.length
            ? `<div class="stack">${favorites
                .map((fav) => {
                  const totals = roundTotals(sumItems(fav.items || []));
                  return `
                    <div class="fav-row">
                      <div>
                        <strong>${escapeHtml(fav.title)}</strong>
                        <div class="muted tiny tnum">${kbjuLine(totals)}</div>
                      </div>
                      <div class="row">
                        <button type="button" class="btn sm" data-use-fav="${fav.id}">Добавить</button>
                        <button type="button" class="icon-btn danger-ghost" data-del-fav="${fav.id}" aria-label="Удалить">${icons.trash(15)}</button>
                      </div>
                    </div>`;
                })
                .join("")}</div>`
            : `<p class="muted">Пока пусто. Нажми «В избранное» на любом приёме в дневнике.</p>`
        }
        <button type="button" class="btn ghost" data-close-sheet>${ru.cancel}</button>
      </div>
    </div>`;
}

function boostersSheet(summary: any, healthProfile: any, settings?: any) {
  const remaining = {
    kcal: Number(summary?.remaining?.kcal || 0),
    protein_g: Math.max(0, Number(summary?.remaining?.protein_g || 25)),
    fat_g: Number(summary?.remaining?.fat_g || 0),
    carbs_g: Number(summary?.remaining?.carbs_g || 0),
  };
  const topUp = suggestTopUps(remaining, settings?.goal_mode || "lose", healthProfile, null, settings?.health_state || "calm");
  const list = topUp.items;
  return `
    <div class="sheet" data-close-sheet>
      <div class="card stack sheet-card" data-sheet-card>
        <div class="spread">
          <h3>${escapeHtml(topUp.title)}</h3>
          <button type="button" class="icon-btn" data-close-sheet aria-label="Закрыть">${icons.close(18)}</button>
        </div>
        <p class="muted">${escapeHtml(topUp.subtitle)}</p>
        ${
          list.length
            ? `<div class="stack">
                ${list
                  .map(
                    (b, idx) => `
                    <div class="fav-row">
                      <div>
                        <strong>${escapeHtml(b.name)}</strong>
                        <div class="muted tiny tnum">${escapeHtml(b.portion)} · ${Math.round(b.kcal)} ккал · Б ${Math.round(b.protein_g)} г · Ж ${escapeHtml(b.fat_label)} · У ${Math.round(b.carbs_g)} г</div>
                      </div>
                      <button type="button" class="btn sm secondary" data-add-booster="${idx}">Записать</button>
                    </div>`,
                  )
                  .join("")}
              </div>`
            : `<p class="muted">Все стандартные варианты пересекаются с твоими ограничениями - добавь любимый белковый продукт вручную.</p>`
        }
        <button type="button" class="btn ghost" data-close-sheet>${ru.cancel}</button>
      </div>
    </div>`;
}

function exerciseSheet(
  ref: { exerciseId?: string; title?: string; weekStart?: string; dayIndex?: number; itemId?: string } | null | undefined,
  healthProfile: any,
  settings?: any,
  userSex?: string | null,
  variantSeed?: number,
  venueTheme?: "gym" | "home" | "outdoor" | "mixed" | null,
) {
  const resolvedVenue =
    venueTheme && ["gym", "home", "outdoor", "mixed"].includes(venueTheme)
      ? venueTheme
      : settings?.training_venue && ["gym", "home", "outdoor", "mixed"].includes(settings.training_venue)
        ? settings.training_venue
        : null;
  const venueClass = resolvedVenue ? ` venue-theme-${resolvedVenue}` : "";
  const ex = findExerciseById(ref?.exerciseId) || (ref?.title ? findExerciseByTitle(ref.title) : undefined);
  if (!ex) {
    return `
      <div class="sheet${venueClass}" data-close-sheet>
        <div class="card stack sheet-card exercise-card${venueClass}" data-sheet-card>
          <div class="spread">
            <h3>${escapeHtml(ref?.title || "Упражнение")}</h3>
            <button type="button" class="icon-btn" data-close-sheet aria-label="Закрыть">${icons.close(18)}</button>
          </div>
          <p class="muted">Делай движение плавно в комфортной амплитуде, с ровным дыханием без задержек.</p>
          <button type="button" class="btn ghost" data-close-sheet>Закрыть</button>
        </div>
      </div>`;
  }
  const med = settings?.module_medical
    ? analyzeMedicalProfile(healthProfile?.medical_conditions || "", healthProfile?.medical_notes || "", "", settings?.health_state || "calm")
    : null;
  const swapId = ex.saferId || ex.easierId;
  const swapEx = swapId ? findExerciseById(swapId) : undefined;
  const safetyNote = med?.workoutRules?.[0] || "";
  const exerciseImg = getExerciseImage(ex, userSex, variantSeed);
  const imgKindClass = exerciseImg && /\/fit-[wm]\//.test(exerciseImg) ? "is-photo" : "is-diagram";

  return `
    <div class="sheet${venueClass}" data-close-sheet>
      <div class="card stack sheet-card exercise-card${venueClass}" data-sheet-card>
        <div class="spread">
          <div>
            <span class="kind-chip">${escapeHtml(ex.category)}</span>
            <h3 style="margin-top:6px">${escapeHtml(ex.title)}</h3>
          </div>
          <button type="button" class="icon-btn" data-close-sheet aria-label="Закрыть">${icons.close(18)}</button>
        </div>
        ${exerciseImg ? `<div class="exercise-media"><img src="${escapeHtml(exerciseImg)}" alt="${escapeHtml(ex.title)}" width="768" height="576" loading="lazy" class="exercise-img ${imgKindClass}" /></div>` : ""}
        <div class="exercise-params">
          <div><span>Подходы</span><strong>${escapeHtml(ex.params.sets)}</strong></div>
          <div><span>Повторы</span><strong>${escapeHtml(ex.params.reps)}</strong></div>
          <div><span>Темп</span><strong>${escapeHtml(ex.params.tempo)}</strong></div>
          <div><span>Отдых</span><strong>${escapeHtml(ex.params.rest)}</strong></div>
        </div>
        <div class="stack" style="gap:6px">
          <h4>Исходное положение</h4>
          <p class="muted">${escapeHtml(ex.start)}</p>
        </div>
        <div class="stack" style="gap:6px">
          <h4>Техника и дыхание</h4>
          <p class="muted">${escapeHtml(ex.breathing)}</p>
          ${safetyNote ? `<div class="adaptation-pill tiny">${escapeHtml(safetyNote)}</div>` : ""}
        </div>
        <div class="stack" style="gap:6px">
          <h4>Частые ошибки</h4>
          <ul class="mistakes-list">
            ${ex.mistakes.map((m) => `<li>${escapeHtml(m)}</li>`).join("")}
          </ul>
        </div>
        <div class="row wrap-gap">
          ${
            swapEx && ref?.weekStart && ref?.itemId != null && ref?.dayIndex != null
              ? `<button type="button" class="btn secondary wrap-btn" data-swap-exercise="${escapeHtml(swapEx.id)}" data-week-start="${escapeHtml(ref.weekStart)}" data-day-index="${ref.dayIndex}" data-item-id="${escapeHtml(ref.itemId)}">Проще / безопаснее: ${escapeHtml(swapEx.title)}</button>`
              : ""
          }
          <button type="button" class="btn ghost" data-close-sheet>Закрыть</button>
        </div>
      </div>
    </div>`;
}

function coachChatSheet(opts: {
  messages: any[];
  loading: boolean;
  listening: boolean;
  draftInput: string;
  photoPreviewUrl: string | null;
  ttsOn: boolean;
  venueClass: string;
}) {
  const { messages, loading, listening, draftInput, photoPreviewUrl, ttsOn, venueClass } = opts;
  const starterPrompts = [
    "Почему мне дали такой план?",
    "Хочу изменить нагрузку",
    "Что лучше добрать по еде сегодня?",
  ];

  return `
    <div class="sheet${venueClass}" data-close-sheet>
      <div class="card stack sheet-card coach-chat-card${venueClass}" data-sheet-card>
        <div class="spread chat-header">
          <h3 class="row">${icons.sparkle(18)}<span>Коуч-чат</span></h3>
          <div class="row" style="gap:6px">
            <button
              type="button"
              class="icon-btn ${ttsOn ? "on" : ""}"
              id="coach-voice-toggle"
              aria-pressed="${ttsOn}"
              aria-label="Озвучивать ответы коуча"
              title="${ttsOn ? "Озвучка ответов включена" : "Озвучка ответов выключена"}"
            >${icons.volume(18)}</button>
            <button type="button" class="btn sm ghost" id="coach-chat-clear" ${!messages.length || loading ? "disabled" : ""}>Очистить</button>
            <button type="button" class="icon-btn" data-close-sheet aria-label="Закрыть">${icons.close(18)}</button>
          </div>
        </div>

        <div class="chat-thread" id="coach-chat-thread">
          ${
            !messages.length && !loading
              ? `<div class="chat-empty stack">
                   <p class="muted">Спроси про план тренировок, цель калорий, белок или самочувствие — разберёмся и при необходимости поправим режим в один тап.</p>
                   <div class="chip-wrap">
                     ${starterPrompts
                       .map(
                         (p) =>
                           `<button type="button" class="chip accent-chip" data-coach-prompt="${escapeHtml(p)}">${escapeHtml(p)}</button>`,
                       )
                       .join("")}
                   </div>
                 </div>`
              : messages
                  .map((msg) => {
                    const isUser = msg.role === "user";
                    const action = !isUser && msg.action ? msg.action : null;
                    const actionAttr = action ? escapeHtml(JSON.stringify(action)) : "";
                    return `
                      <div class="chat-msg ${isUser ? "user" : "assistant"}">
                        <div class="chat-bubble ${isUser ? "user" : "assistant"}">${escapeHtml(msg.content || "")}</div>
                        ${
                          action
                            ? `<button type="button" class="btn sm secondary wrap-btn chat-action-btn" data-coach-apply-action="${actionAttr}">✨ ${escapeHtml(action.label || "Применить")}</button>`
                            : ""
                        }
                      </div>`;
                  })
                  .join("")
          }
          ${loading ? `<div class="chat-msg assistant"><div class="chat-bubble assistant typing">Коуч думает…</div></div>` : ""}
        </div>

        ${
          photoPreviewUrl
            ? `<div class="chat-photo-preview">
                 <img src="${photoPreviewUrl}" alt="Прикреплённое фото" class="chat-photo-thumb" />
                 <span class="muted chat-photo-caption">Фото готово к отправке</span>
                 <button type="button" class="icon-btn chat-photo-clear" id="coach-chat-photo-clear" aria-label="Убрать фото" title="Убрать фото" ${loading ? "disabled" : ""}>${icons.close(16)}</button>
               </div>`
            : ""
        }

        <div class="chat-composer">
          <textarea
            class="field"
            id="coach-chat-input"
            rows="2"
            placeholder="Спроси про еду, фото, вес или план..."
            ${loading ? "disabled" : ""}
          >${escapeHtml(draftInput)}</textarea>
          <div class="chat-composer-actions">
            <div class="chat-composer-tools">
              <label
                class="icon-btn chat-tool-btn${loading ? " is-disabled" : ""}"
                aria-label="Снять фото"
                title="Камера"
              >
                <input id="coach-chat-camera" class="visually-hidden" type="file" accept="image/*" capture="environment" ${loading ? "disabled" : ""} />
                ${icons.camera(18)}
              </label>
              <label
                class="icon-btn chat-tool-btn${loading ? " is-disabled" : ""}"
                aria-label="Выбрать фото из галереи"
                title="Галерея"
              >
                <input id="coach-chat-gallery" class="visually-hidden" type="file" accept="image/*" ${loading ? "disabled" : ""} />
                ${icons.gallery(18)}
              </label>
              <button
                type="button"
                class="icon-btn chat-tool-btn chat-mic-btn ${listening ? "listening" : ""}"
                id="coach-chat-mic"
                aria-label="Голосовой ввод"
                title="Продиктовать"
                ${loading ? "disabled" : ""}
              >${icons.mic(18)}</button>
            </div>
            <button type="button" class="btn sm" id="coach-chat-send" ${loading ? "disabled" : ""}>Отправить</button>
          </div>
        </div>
      </div>
    </div>`;
}
