import "./styles.css";
import { client, ApiError } from "./api";
import { escapeHtml, parseGrams } from "./format";
import { icons } from "./icons";
import { blobToDataUrl, compressImage, validateImageFile } from "./image";
import {
  clearInstallDismissed,
  detectPlatform,
  dismissInstallPrompt,
  installBannerHtml,
  isInstallDismissed,
  isStandaloneMode,
  type BeforeInstallPromptEvent,
  type InstallPlatform,
} from "./install";
import { ru } from "./i18n/ru";
import { enqueueAction, flushQueue, loadQueue } from "./offline";
import { canListen, listenRu, speakRu } from "./speech";
import { applyVariantProfile, createOilItem, suggestTopUps } from "../shared/foods";
import { startFromCycleDay } from "../shared/cycle";
import { addDaysIso, applyPortionMath, calculateMifflinTargets, capitalizeDishName, roundTotals, suggestMealType, sumItems } from "../shared/nutrition";
import { analyzeMedicalProfile } from "../shared/medical-rules";
import { PASSWORD_MAX_LENGTH } from "../shared/password";
import { canSavePhotoDraft } from "../shared/photo";
import { ruDate } from "./format";
import { avatarInitial, loginView, onboardingView } from "./views/login";
import { buildMedicalGuidance, inferGoalMode, profileView, type MifflinExtendedInput } from "./views/profile";
import { progressView } from "./views/progress";
import { sheetView, type SheetType } from "./views/sheets";
import { kbjuLine, sourceBadge, todayView } from "./views/today";
import { workoutsView } from "./views/workouts";

type Tab = "today" | "workouts" | "progress" | "profile";

const state: {
  tab: Tab;
  me: any;
  summary: any;
  habits: any;
  checkin: any;
  plan: any;
  planToday: string | null;
  weather: any;
  dayOverride: any;
  selectedWorkoutDay: number | null;
  showAllWorkoutDays: boolean;
  exerciseRef: { exerciseId?: string; title?: string; weekStart?: string; dayIndex?: number; itemId?: string } | null;
  history: any;
  historyDays: 7 | 30;
  healthProfile: any;
  medicalMarkers: any[];
  labDraft: any[] | null;
  syncTokenRaw: string | null;
  activityDraft: any | null;
  favorites: any[];
  accounts: Array<{ username: string; display_name: string }>;
  selectedUser: string;
  showPassword: boolean;
  selectedDate: string;
  draft: any;
  baseDraftItems: any[];
  fractionPct: number;
  mealType: string;
  advice: string;
  adviceLoading: boolean;
  adviceCached: boolean;
  sheet: SheetType;
  sheetVariantSeed: number;
  uiVisualSeed: number;
  photoMode: "auto" | "plate" | "label";
  photoComment: string;
  photoBlob: Blob | null;
  photoPreviewUrl: string | null;
  selectedChips: string[];
  textValue: string;
  recalcText: string;
  listening: boolean;
  aiBusyLabel: string | null;
  coachMessages: any[];
  coachChatLoading: boolean;
  coachListening: boolean;
  coachDraftInput: string;
  coachPhotoBlob: Blob | null;
  coachPhotoPreviewUrl: string | null;
  deleteConfirmMealId: number | null;
  offline: boolean;
  syncing: boolean;
  installStandalone: boolean;
  installDismissed: boolean;
  installHelpOpen: boolean;
  installPlatform: InstallPlatform;
} = {
  tab: "today",
  me: null,
  summary: null,
  habits: null,
  checkin: null,
  plan: null,
  planToday: null,
  weather: null,
  dayOverride: null,
  selectedWorkoutDay: null,
  showAllWorkoutDays: false,
  exerciseRef: null,
  history: null,
  historyDays: 7,
  healthProfile: null,
  medicalMarkers: [],
  labDraft: null,
  syncTokenRaw: null,
  activityDraft: null,
  favorites: [],
  accounts: [],
  selectedUser: readLastUser(),
  showPassword: false,
  selectedDate: localTodayIso(),
  draft: null,
  baseDraftItems: [],
  fractionPct: 100,
  mealType: "lunch",
  advice: "",
  adviceLoading: false,
  adviceCached: false,
  sheet: null,
  sheetVariantSeed: 0,
  uiVisualSeed: Math.floor(Math.random() * 1_000_000),
  photoMode: "auto",
  photoComment: "",
  photoBlob: null,
  photoPreviewUrl: null,
  selectedChips: [],
  textValue: "",
  recalcText: "",
  listening: false,
  aiBusyLabel: null,
  coachMessages: [],
  coachChatLoading: false,
  coachListening: false,
  coachDraftInput: "",
  coachPhotoBlob: null,
  coachPhotoPreviewUrl: null,
  deleteConfirmMealId: null,
  offline: typeof navigator !== "undefined" ? !navigator.onLine : false,
  syncing: false,
  installStandalone: isStandaloneMode(),
  installDismissed: isInstallDismissed(),
  installHelpOpen: false,
  installPlatform: detectPlatform(),
};

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;

function currentInstallBanner(placement: "login" | "today"): string {
  return installBannerHtml({
    canNativePrompt: Boolean(deferredInstallPrompt),
    platform: state.installPlatform,
    expanded: state.installHelpOpen,
    standalone: state.installStandalone,
    dismissed: state.installDismissed,
    placement,
  });
}

const LAST_USER_KEY = "smartcal_last_user";
let cleanupConfirmUntil = 0;
let stopCoachRec: (() => void) | null = null;

function readLastUser(): string {
  try {
    return localStorage.getItem(LAST_USER_KEY) || "valerii";
  } catch {
    return "valerii";
  }
}

function saveLastUser(username: string): void {
  try {
    localStorage.setItem(LAST_USER_KEY, username);
  } catch {}
}

function parseLocaleNum(value: unknown): number {
  const s = String(value ?? "").trim().replace(",", ".");
  if (!s) return NaN;
  return Number(s);
}

function resetUserState() {
  clearPhotoPreview();
  state.me = null;
  state.summary = null;
  state.habits = null;
  state.checkin = null;
  state.plan = null;
  state.dayOverride = null;
  state.selectedWorkoutDay = null;
  state.showAllWorkoutDays = false;
  state.history = null;
  state.healthProfile = null;
  state.medicalMarkers = [];
  state.labDraft = null;
  state.favorites = [];
  state.draft = null;
  state.baseDraftItems = [];
  state.fractionPct = 100;
  state.advice = "";
  state.adviceCached = false;
  state.adviceLoading = false;
  state.sheet = null;
  state.photoComment = "";
  state.textValue = "";
  state.recalcText = "";
  state.listening = false;
  state.aiBusyLabel = null;
  state.coachMessages = [];
  state.coachChatLoading = false;
  state.coachListening = false;
  state.coachDraftInput = "";
  stopCoachRec?.();
  stopCoachRec = null;
  state.deleteConfirmMealId = null;
  state.tab = "today";
}

function localTodayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

const gramTimers = new Map<string, number>();
const app = document.querySelector<HTMLDivElement>("#app")!;

function applyTheme(mode = state.me?.settings?.theme || "light") {
  const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  const effective = mode === "auto" ? (prefersDark ? "dark" : "light") : mode;
  document.documentElement.dataset.theme = effective === "dark" ? "dark" : "light";
}

function toast(message: string) {
  document.querySelector(".toast")?.remove();
  const el = document.createElement("div");
  el.className = "toast";
  el.setAttribute("role", "status");
  el.textContent = message;
  document.body.append(el);
  window.setTimeout(() => el.remove(), 2800);
}

function smartDefaultMealType(): string {
  const existing = (state.summary?.meals || []).map((m: any) => m.meal_type);
  return suggestMealType(new Date().getHours(), existing);
}

async function syncOfflineIfNeeded() {
  const uid = state.me?.user?.id;
  if (!uid || !navigator.onLine || state.syncing) return;
  if (!loadQueue(uid).length) return;
  state.syncing = true;
  render();
  try {
    const res = await flushQueue(uid);
    if (res.synced > 0) {
      toast(`Отправлено записей из очереди: ${res.synced}`);
      await refreshDay();
    }
  } finally {
    state.syncing = false;
    render();
  }
}

async function boot() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
  window.addEventListener("online", () => {
    state.offline = false;
    syncOfflineIfNeeded().catch(() => {});
    render();
  });
  window.addEventListener("offline", () => {
    state.offline = true;
    render();
  });
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e as BeforeInstallPromptEvent;
    render();
  });
  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    state.installStandalone = true;
    state.installHelpOpen = false;
    toast("SmartCal добавлен на экран «Домой»");
    render();
  });
  window.matchMedia?.("(display-mode: standalone)")?.addEventListener?.("change", (ev) => {
    state.installStandalone = ev.matches || isStandaloneMode();
    render();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") syncOfflineIfNeeded().catch(() => {});
  });
  document.addEventListener("paste", handleDesktopPaste);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.sheet && !state.aiBusyLabel) {
      clearPhotoPreview();
      state.sheet = null;
      render();
    }
  });

  try {
    state.me = await client.me();
    state.healthProfile = state.me.health_profile || null;
    state.selectedDate = state.me.today || state.selectedDate;
    applyTheme(state.me.settings?.theme || "light");
    const deviceTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (deviceTz && state.me.settings?.timezone && deviceTz !== state.me.settings.timezone) {
      client
        .settingsSave({ timezone: deviceTz })
        .then((res) => {
          if (state.me) state.me.settings = res.settings;
        })
        .catch(() => {});
    }
    await syncOfflineIfNeeded();
    await refreshDay();
    if (state.tab === "workouts" && !state.me.settings?.module_workouts) state.tab = "today";
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      const data = await client.accounts().catch(() => ({ accounts: [] }));
      state.accounts = data.accounts;
      state.me = null;
      applyTheme("light");
    } else {
      toast(ru.errorGeneric);
    }
  }
  render();
}

async function refreshDay(date = state.selectedDate) {
  state.selectedDate = date;
  const s = state.me?.settings || {};
  const [summary, habits, checkin, plan] = await Promise.all([
    client.summary(date),
    s.module_missions !== false ? client.habits(date).catch(() => null) : Promise.resolve(null),
    client.checkinGet(date).catch(() => ({ checkin: null })),
    s.module_workouts !== false ? client.planGet().catch(() => ({ plan: null })) : Promise.resolve({ plan: null }),
  ]);
  state.summary = summary;
  state.habits = habits;
  state.checkin = checkin.checkin;
  state.plan = plan.plan;
  state.mealType = smartDefaultMealType();

  if (summary.advice) {
    state.advice = summary.advice;
    state.adviceCached = true;
  } else if (s.module_coach !== false && !s.coach_manual_only && !state.advice) {
    fetchCoachAdvice(false).catch(() => {});
  } else {
    state.advice = summary.advice || "";
    state.adviceCached = Boolean(summary.advice);
  }
}

async function fetchCoachAdvice(force: boolean) {
  if (state.me?.settings?.module_coach === false) return;
  state.adviceLoading = true;
  render();
  try {
    const res = await client.advice({ force, date: state.selectedDate });
    if (res?.disabled) {
      state.advice = "";
      state.adviceCached = false;
    } else if (res?.text) {
      state.advice = res.text;
      state.adviceCached = Boolean(res.cached);
      if (force && state.me?.settings?.advice_voice) speakRu(res.text, state.me?.user?.sex);
    }
  } catch (err) {
    toast(err instanceof Error ? err.message : ru.errorGeneric);
  } finally {
    state.adviceLoading = false;
    render();
  }
}

function clearPhotoPreview() {
  if (state.photoPreviewUrl) URL.revokeObjectURL(state.photoPreviewUrl);
  state.photoPreviewUrl = null;
  state.photoBlob = null;
  state.selectedChips = [];
  state.photoComment = "";
}

async function handleSelectedPhotoFile(file: File) {
  const invalid = validateImageFile(file);
  if (invalid) {
    toast(invalid);
    return;
  }
  try {
    const blob = await compressImage(file);
    clearPhotoPreview();
    state.photoBlob = blob;
    state.photoPreviewUrl = URL.createObjectURL(blob);
    state.sheet = "photo";
    render();
  } catch (err) {
    toast(err instanceof Error ? err.message : ru.errorGeneric);
  }
}

function handleDesktopPaste(event: ClipboardEvent) {
  if (!state.me || state.sheet === "review") return;
  const items = event.clipboardData?.items;
  if (!items) return;
  for (const item of items) {
    if (item.type.startsWith("image/")) {
      const file = item.getAsFile();
      if (file) {
        event.preventDefault();
        handleSelectedPhotoFile(file);
      }
      return;
    }
  }
}

function buildPhotoComment(): string {
  const raw = app.querySelector<HTMLTextAreaElement>("#photo-comment")?.value ?? state.photoComment;
  const parts = [...state.selectedChips, raw.trim()].filter(Boolean);
  return parts.join(", ");
}

function resolveEquipmentForVenue(venue: string, currentEquipment?: string | null): string {
  const cur = currentEquipment || "walking_only";
  if (venue === "gym") return "gym";
  if (venue === "outdoor") return "walking_only";
  if (venue === "home") {
    return cur === "home_bodyweight" || cur === "home_gear" ? cur : "home_gear";
  }
  if (venue === "mixed") {
    return cur === "walking_only" ? "home_gear" : cur;
  }
  return cur;
}

function computeStepsUpdateOnSwitch(
  overrides: { venue?: string; equipment?: string; pace?: string },
  paceChanged: boolean,
): { steps_goal_min: number; steps_goal_max: number } | null {
  const s = state.me?.settings;
  if (!s || s.health_state === "flare") return null;
  const savedMax = Number(s.steps_goal_max ?? 0);
  if (!paceChanged && savedMax > 6000) return null;
  const u = state.me?.user || {};
  const p = state.healthProfile || state.me?.health_profile || {};
  const med = buildMedicalGuidance(s, p, state.medicalMarkers || []);
  const mifflinSex: "male" | "female" | "other" = u.sex === "male" || u.sex === "female" ? u.sex : "other";
  const weightKg = Number(u.weight_kg) || 70;
  const heightCm = Number(u.height_cm) || 170;
  const age = u.birth_year ? Math.max(16, new Date().getFullYear() - Number(u.birth_year)) : 35;
  const goalMode = inferGoalMode(
    String(s.goal_mode || "lose"),
    u.weight_kg != null ? Number(u.weight_kg) : null,
    s.target_weight_kg != null ? Number(s.target_weight_kg) : null,
  );
  const calc = calculateMifflinTargets({
    sex: mifflinSex,
    age,
    height_cm: heightCm,
    weight_kg: weightKg,
    activity_level: s.activity_level || "sedentary",
    goal_mode: goalMode,
    target_weight_kg: s.target_weight_kg ?? null,
    target_months: s.target_months ?? null,
    steps_goal_min: null,
    training_venue: overrides.venue ?? s.training_venue ?? null,
    equipment: overrides.equipment ?? p.equipment ?? null,
    preferred_pace: overrides.pace ?? p.preferred_pace ?? null,
    medical_flags: med?.flags ?? null,
    health_state: s.health_state || "calm",
  } as MifflinExtendedInput);
  return {
    steps_goal_min: calc.recommended_steps_min,
    steps_goal_max: calc.recommended_steps_max,
  };
}

async function runPhotoAnalyze(skipNotes: boolean) {
  if (!state.photoBlob || state.aiBusyLabel) return;
  const comment = skipNotes ? "" : buildPhotoComment();
  state.aiBusyLabel = ru.aiWorkingTitle;
  render();
  try {
    let draft: any;
    try {
      draft = await client.analyzePhoto(state.photoBlob, comment, state.photoMode);
    } catch (err) {
      const isTransient =
        (err instanceof ApiError && [408, 502, 503, 504, 520, 522, 524].includes(err.status)) ||
        err instanceof TypeError;
      if (!isTransient || !state.photoBlob) throw err;
      const smaller = await compressImage(state.photoBlob, 768, 0.6, 160_000);
      state.photoBlob = smaller;
      draft = await client.analyzePhoto(smaller, comment, state.photoMode);
    }
    if (!canSavePhotoDraft(draft)) {
      toast(draft.reject_message || draft.notes || "Не получилось разобрать фото. Выбери другой снимок.");
      return;
    }
    state.draft = draft;
    state.baseDraftItems = JSON.parse(JSON.stringify(draft.items || []));
    state.fractionPct = 100;
    state.recalcText = "";
    state.mealType = smartDefaultMealType();
    clearPhotoPreview();
    state.sheet = "review";
  } catch (err) {
    toast(err instanceof Error ? err.message : ru.errorGeneric);
  } finally {
    state.aiBusyLabel = null;
    render();
  }
}

function scrollCoachChatToBottom() {
  window.requestAnimationFrame(() => {
    const thread = app.querySelector<HTMLElement>("#coach-chat-thread");
    if (thread) thread.scrollTop = thread.scrollHeight;
  });
}

function clearCoachPhotoPreview() {
  if (state.coachPhotoPreviewUrl) URL.revokeObjectURL(state.coachPhotoPreviewUrl);
  state.coachPhotoPreviewUrl = null;
  state.coachPhotoBlob = null;
}

async function handleSelectedCoachPhotoFile(file: File) {
  const invalid = validateImageFile(file);
  if (invalid) {
    toast(invalid);
    return;
  }
  try {
    const blob = await compressImage(file, 960, 0.76, 220_000);
    clearCoachPhotoPreview();
    state.coachPhotoBlob = blob;
    state.coachPhotoPreviewUrl = URL.createObjectURL(blob);
    render();
    scrollCoachChatToBottom();
  } catch (err) {
    toast(err instanceof Error ? err.message : ru.errorGeneric);
  }
}

async function sendCoachChatMessage(rawText: string) {
  const text = rawText.trim().slice(0, 1000);
  const photoBlob = state.coachPhotoBlob;
  if ((!text && !photoBlob) || state.coachChatLoading) return;
  const optimisticContent = photoBlob
    ? `[Фото] ${text || "Разбери это фото в контексте моей цели и дня."}`
    : text;
  state.coachDraftInput = "";
  clearCoachPhotoPreview();
  state.coachChatLoading = true;
  state.coachMessages = [
    ...state.coachMessages,
    { id: Date.now(), role: "user", content: optimisticContent, action: null, created_at: new Date().toISOString() },
  ];
  render();
  scrollCoachChatToBottom();
  try {
    const imageDataUrl = photoBlob ? await blobToDataUrl(photoBlob) : null;
    const res = await client.coachChatSend(text, imageDataUrl);
    if (Array.isArray(res.messages)) {
      state.coachMessages = res.messages;
    }
    if (res.reply && state.me?.settings?.advice_voice) {
      speakRu(res.reply, state.me?.user?.sex);
    }
  } catch (err) {
    toast(err instanceof Error ? err.message : ru.errorGeneric);
  } finally {
    state.coachChatLoading = false;
    render();
    scrollCoachChatToBottom();
  }
}

async function applyCoachAction(action: any) {
  if (!action || typeof action !== "object" || state.aiBusyLabel) return;
  const type = String(action.type || "");
  const payload = (action.payload && typeof action.payload === "object" ? action.payload : {}) as Record<string, any>;
  if (type === "rebuild_plan" && state.me?.settings?.module_workouts === false) {
    toast("Модуль тренировок выключен в профиле");
    return;
  }

  state.aiBusyLabel = type === "log_meal" ? "Записываю приём в дневник…" : "Применяю изменение и обновляю план…";
  render();
  try {
    const canWorkouts = state.me?.settings?.module_workouts !== false;

    if (type === "update_pace" && typeof payload.preferred_pace === "string") {
      const pace = payload.preferred_pace;
      const stepsUpdate = computeStepsUpdateOnSwitch({ pace }, true);
      const [hpRes] = await Promise.all([
        client.saveHealthProfile({ preferred_pace: pace }),
        stepsUpdate ? client.settingsSave(stepsUpdate) : Promise.resolve(null),
      ]);
      state.me = await client.me();
      state.healthProfile = hpRes?.profile ?? state.me.health_profile ?? state.healthProfile;
      if (stepsUpdate) await refreshDay().catch(() => {});
      if (canWorkouts) {
        const planRes = await client.planMake();
        state.plan = planRes.plan;
        state.planToday = planRes.today ?? state.me?.today ?? state.planToday;
        state.selectedWorkoutDay = null;
      }
      toast("Интенсивность и план обновлены");
    } else if (type === "update_venue" && typeof payload.training_venue === "string") {
      const venue = payload.training_venue;
      const nextEquipment = resolveEquipmentForVenue(venue, state.healthProfile?.equipment);
      const stepsUpdate = computeStepsUpdateOnSwitch({ venue, equipment: nextEquipment }, false);
      await Promise.all([
        client.settingsSave({ training_venue: venue, ...(stepsUpdate || {}) }),
        client.saveHealthProfile({ equipment: nextEquipment }),
      ]);
      const [meRes, hpRes] = await Promise.all([
        client.me(),
        client.healthProfile().catch(() => ({ profile: null })),
      ]);
      state.me = meRes;
      state.healthProfile = hpRes.profile ?? meRes.health_profile ?? state.healthProfile;
      if (stepsUpdate) await refreshDay().catch(() => {});
      if (canWorkouts) {
        const planRes = await client.planMake();
        state.plan = planRes.plan;
        state.planToday = planRes.today ?? state.me?.today ?? state.planToday;
        state.selectedWorkoutDay = null;
      }
      toast("Площадка и план обновлены");
    } else if (type === "update_focus" && typeof payload.training_focus === "string") {
      const hpRes = await client.saveHealthProfile({ training_focus: payload.training_focus });
      state.healthProfile = hpRes?.profile ?? { ...(state.healthProfile || {}), training_focus: payload.training_focus };
      if (state.me?.health_profile) state.me.health_profile = state.healthProfile;
      if (canWorkouts) {
        const planRes = await client.planMake();
        state.plan = planRes.plan;
        state.planToday = planRes.today ?? state.me?.today ?? state.planToday;
        state.selectedWorkoutDay = null;
      }
      toast("Фокус и план обновлены");
    } else if (type === "update_steps") {
      const min = Math.round(Number(payload.steps_goal_min));
      const max = Math.round(Number(payload.steps_goal_max));
      if (!Number.isFinite(min) || !Number.isFinite(max) || max < min) {
        throw new Error("Некорректная цель шагов");
      }
      const res = await client.settingsSave({ steps_goal_min: min, steps_goal_max: max });
      if (state.me) state.me.settings = res.settings;
      await refreshDay().catch(() => {});
      if (canWorkouts) {
        const planRes = await client.planMake();
        state.plan = planRes.plan;
        state.planToday = planRes.today ?? state.me?.today ?? state.planToday;
        state.selectedWorkoutDay = null;
      }
      toast(`Цель шагов обновлена: ${min}–${max}`);
    } else if (type === "update_schedule") {
      const patch: Record<string, unknown> = {};
      if (typeof payload.wake_time === "string") patch.wake_time = payload.wake_time;
      if (typeof payload.quiet_from === "string") patch.quiet_from = payload.quiet_from;
      if (typeof payload.quiet_to === "string") patch.quiet_to = payload.quiet_to;
      if (payload.day_cutoff_hour != null) patch.day_cutoff_hour = Number(payload.day_cutoff_hour);
      if (payload.day_cutoff_min != null) patch.day_cutoff_min = Number(payload.day_cutoff_min);
      if (!Object.keys(patch).length) throw new Error("Нет корректных параметров графика");
      const res = await client.settingsSave(patch);
      if (state.me) state.me.settings = res.settings;
      await refreshDay().catch(() => {});
      toast("График и тихие часы обновлены");
    } else if (type === "update_weight") {
      if (payload.weight_kg != null) {
        await client.saveWeight(Number(payload.weight_kg), state.selectedDate);
      }
      const settingsPatch: Record<string, unknown> = {};
      if (payload.target_weight_kg != null) settingsPatch.target_weight_kg = Number(payload.target_weight_kg);
      if (payload.target_months != null) settingsPatch.target_months = Number(payload.target_months);
      if (Object.keys(settingsPatch).length) {
        const sRes = await client.settingsSave(settingsPatch);
        if (state.me) state.me.settings = sRes.settings;
      }
      state.me = await client.me();
      await refreshDay().catch(() => {});
      toast("Вес и цель обновлены");
    } else if (type === "update_preferences") {
      const cur = state.healthProfile || state.me?.health_profile || {};
      const appendList = (existing: unknown, addition: unknown) => {
        const add = String(addition || "").trim();
        if (!add) return String(existing || "");
        const prev = String(existing || "").trim();
        if (!prev) return add;
        if (prev.toLowerCase().includes(add.toLowerCase())) return prev;
        return `${prev}, ${add}`;
      };
      const patch: Record<string, string> = {};
      if (payload.add_favorite) patch.favorite_foods = appendList(cur.favorite_foods, payload.add_favorite);
      if (payload.add_disliked) patch.disliked_foods = appendList(cur.disliked_foods, payload.add_disliked);
      if (payload.add_allergy) patch.allergies = appendList(cur.allergies, payload.add_allergy);
      if (payload.add_cuisines) patch.preferred_cuisines = appendList(cur.preferred_cuisines, payload.add_cuisines);
      if (!Object.keys(patch).length) throw new Error("Нечего дополнить");
      const hpRes = await client.saveHealthProfile(patch);
      state.healthProfile = hpRes?.profile ?? { ...cur, ...patch };
      if (state.me?.health_profile) state.me.health_profile = state.healthProfile;
      toast("Предпочтения дополнены");
    } else if (type === "add_medical_note") {
      const cur = state.healthProfile || state.me?.health_profile || {};
      const appendNote = (existing: unknown, addition: unknown) => {
        const add = String(addition || "").trim();
        if (!add) return String(existing || "");
        const prev = String(existing || "").trim();
        if (!prev) return add;
        if (prev.toLowerCase().includes(add.toLowerCase())) return prev;
        return `${prev}; ${add}`;
      };
      const patch: Record<string, string> = {};
      if (payload.add_injury) patch.injuries = appendNote(cur.injuries, payload.add_injury);
      if (payload.add_medical_note) patch.medical_notes = appendNote(cur.medical_notes, payload.add_medical_note);
      if (payload.add_medical_condition) {
        patch.medical_conditions = appendNote(cur.medical_conditions, payload.add_medical_condition);
      }
      if (!Object.keys(patch).length) throw new Error("Нечего добавить");
      const hpRes = await client.saveHealthProfile(patch);
      state.healthProfile = hpRes?.profile ?? { ...cur, ...patch };
      if (state.me?.health_profile) state.me.health_profile = state.healthProfile;
      toast("Запись добавлена в медпрофиль");
    } else if (type === "rebuild_plan") {
      const planRes = await client.planMake();
      state.plan = planRes.plan;
      state.planToday = planRes.today ?? state.me?.today ?? state.planToday;
      state.selectedWorkoutDay = null;
      toast("План тренировок пересобран");
    } else if (type === "log_meal") {
      const items = Array.isArray(payload.items) ? payload.items : [];
      if (!items.length) throw new Error("Нет блюд для записи");
      await client.saveMeal({
        date: state.selectedDate,
        meal_type: payload.meal_type || "snack",
        source: "photo",
        items,
      });
      await refreshDay();
      toast("Записано в дневник");
    }

    state.advice = "";
    if (state.summary) state.summary.advice = null;
    state.history = null;
  } catch (err) {
    toast(err instanceof Error ? err.message : ru.errorGeneric);
  } finally {
    state.aiBusyLabel = null;
    render();
    scrollCoachChatToBottom();
  }
}

function render() {
  if (!state.me) {
    app.innerHTML = loginView({
      accounts: state.accounts,
      selectedUser: state.selectedUser,
      showPassword: state.showPassword,
      installBannerHtml: currentInstallBanner("login"),
    });
    bindLogin();
    return;
  }
  if (!state.me.user.onboarding_complete) {
    app.innerHTML = onboardingView(state.me.user);
    bindOnboarding();
    return;
  }

  const s = state.me.settings || {};
  const tabs: Array<{ id: Tab; label: string; icon: string }> = [
    { id: "today", label: ru.today, icon: icons.today(19) },
    ...(s.module_workouts !== false ? [{ id: "workouts" as Tab, label: ru.workouts, icon: icons.workouts(19) }] : []),
    { id: "progress", label: ru.progress, icon: icons.progress(19) },
    { id: "profile", label: ru.profile, icon: icons.profile(19) },
  ];
  if (!tabs.some((t) => t.id === state.tab)) state.tab = "today";

  app.innerHTML = `
    <div class="shell">
      <header class="topbar">
        <div class="brand-group">
          ${icons.logo(34)}
          <div>
            <strong>${ru.app}</strong>
            <span class="tagline">${ru.tagline}</span>
          </div>
        </div>
        <div class="topbar-actions">
          ${
            state.me?.settings?.module_coach !== false
              ? `<button type="button" class="coach-topbar-btn" data-open="coach_chat" aria-label="Открыть чат с коучем">
                   ${icons.chat(16)}
                   <span>Коуч</span>
                 </button>`
              : ""
          }
          <button type="button" class="avatar-pill" data-tab="profile" aria-label="Открыть профиль">
            <span class="avatar-dot">${escapeHtml(avatarInitial(state.me.user.display_name))}</span>
            <span>${escapeHtml(state.me.user.display_name)}</span>
          </button>
        </div>
      </header>

      ${state.offline ? `<div class="banner offline">${ru.offlineBanner}</div>` : ""}
      ${state.syncing ? `<div class="banner offline">${ru.syncingBanner}</div>` : ""}
      ${state.me.demo_ai ? `<div class="banner">${ru.demoBanner}</div>` : ""}
      ${state.tab === "today" ? currentInstallBanner("today") : ""}

      <nav class="nav" aria-label="Навигация">
        ${tabs
          .map(
            (t) =>
              `<button type="button" data-tab="${t.id}" class="${state.tab === t.id ? "on" : ""}">${t.icon}<span>${t.label}</span></button>`,
          )
          .join("")}
      </nav>
      <main>${renderView()}</main>
    </div>
    ${sheetView({
      sheet: state.sheet,
      draft: state.draft,
      mealType: state.mealType,
      photoMode: state.photoMode,
      photoComment: state.photoComment,
      photoPreviewUrl: state.photoPreviewUrl,
      selectedChips: state.selectedChips,
      textValue: state.textValue,
      recalcText: state.recalcText,
      listening: state.listening,
      aiBusyLabel: state.aiBusyLabel,
      favorites: state.favorites,
      summary: state.summary,
      healthProfile: state.healthProfile,
      settings: state.me?.settings,
      userSex: state.me?.user?.sex,
      venueTheme:
        state.sheet === "exercise" || state.tab === "workouts"
          ? (state.me?.settings?.training_venue ?? null)
          : null,
      exerciseRef: state.exerciseRef,
      variantSeed: state.sheetVariantSeed,
      fractionPct: state.fractionPct,
      coachMessages: state.coachMessages,
      coachChatLoading: state.coachChatLoading,
      coachListening: state.coachListening,
      coachDraftInput: state.coachDraftInput,
      coachPhotoPreviewUrl: state.coachPhotoPreviewUrl,
    })}
  `;

  document.body.classList.toggle("sheet-open", Boolean(state.sheet || state.aiBusyLabel));
  bindShell();
}

function renderView() {
  if (state.tab === "workouts") return workoutsView({ ...state, uiVisualSeed: state.uiVisualSeed });
  if (state.tab === "progress") return progressView({ ...state, uiVisualSeed: state.uiVisualSeed });
  if (state.tab === "profile") return profileView({ ...state, uiVisualSeed: state.uiVisualSeed });
  return todayView({ ...state, uiVisualSeed: state.uiVisualSeed });
}

async function triggerInstallAction() {
  if (deferredInstallPrompt) {
    const promptEv = deferredInstallPrompt;
    deferredInstallPrompt = null;
    try {
      await promptEv.prompt();
      const choice = await promptEv.userChoice;
      if (choice.outcome === "accepted") {
        state.installStandalone = true;
        state.installHelpOpen = false;
      }
    } catch {
      state.installHelpOpen = true;
    }
    render();
    return;
  }
  state.installHelpOpen = !state.installHelpOpen;
  render();
}

function bindInstallActions() {
  app.querySelectorAll<HTMLButtonElement>("[data-install-action]").forEach((btn) => {
    btn.onclick = () => void triggerInstallAction();
  });
  app.querySelectorAll<HTMLButtonElement>("[data-install-dismiss]").forEach((btn) => {
    btn.onclick = () => {
      dismissInstallPrompt();
      state.installDismissed = true;
      state.installHelpOpen = false;
      render();
    };
  });
  app.querySelector<HTMLButtonElement>("#profile-install-btn")?.addEventListener("click", () => {
    if (deferredInstallPrompt) {
      void triggerInstallAction();
      return;
    }
    clearInstallDismissed();
    state.installDismissed = false;
    state.installHelpOpen = true;
    state.tab = "today";
    state.uiVisualSeed = Math.floor(Math.random() * 1_000_000);
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
}

function bindLogin() {
  bindInstallActions();
  app.querySelectorAll<HTMLButtonElement>("[data-user]").forEach((btn) => {
    btn.onclick = () => {
      const typed = app.querySelector<HTMLInputElement>("#login-pin")?.value || "";
      state.selectedUser = btn.dataset.user || "valerii";
      saveLastUser(state.selectedUser);
      render();
      const input = app.querySelector<HTMLInputElement>("#login-pin");
      if (input && typed) input.value = typed;
    };
  });
  app.querySelector("#toggle-pw")?.addEventListener("click", () => {
    const val = app.querySelector<HTMLInputElement>("#login-pin")?.value || "";
    state.showPassword = !state.showPassword;
    render();
    const input = app.querySelector<HTMLInputElement>("#login-pin");
    if (input) input.value = val;
  });
  app.querySelector<HTMLFormElement>("#login-form")!.onsubmit = async (event) => {
    event.preventDefault();
    const pin = new FormData(event.currentTarget as HTMLFormElement).get("pin")?.toString() || "";
    if (!pin) return toast("Введите пароль");
    if (pin.length > PASSWORD_MAX_LENGTH) return toast(`Пароль: до ${PASSWORD_MAX_LENGTH} символов`);
    try {
      await client.login(state.selectedUser, pin);
      saveLastUser(state.selectedUser);
      resetUserState();
      state.me = await client.me();
      state.healthProfile = state.me.health_profile || null;
      state.selectedDate = state.me.today || localTodayIso();
      applyTheme(state.me.settings?.theme || "light");
      await refreshDay();
      render();
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    }
  };
}

async function doLogout() {
  await client.logout().catch(() => {});
  resetUserState();
  const data = await client.accounts().catch(() => ({ accounts: [] }));
  state.accounts = data.accounts;
  applyTheme("light");
  render();
}

function bindOnboarding() {
  app.querySelectorAll<HTMLButtonElement>("[data-logout]").forEach((btn) => {
    btn.onclick = () => void doLogout();
  });
  app.querySelector<HTMLFormElement>("#onboard-form")!.onsubmit = async (event) => {
    event.preventDefault();
    const fd = new FormData(event.currentTarget as HTMLFormElement);
    const height = parseLocaleNum(fd.get("height_cm"));
    const weight = parseLocaleNum(fd.get("weight_kg"));
    const birth = parseLocaleNum(fd.get("birth_year"));
    const sex = String(fd.get("sex") || "female") as "male" | "female";
    const goal = String(fd.get("goal_mode") || "maintain") as "lose" | "maintain" | "gain";
    const activity = String(fd.get("activity_level") || "light") as "sedentary" | "light" | "moderate" | "active";
    if (!Number.isFinite(height) || !Number.isFinite(weight) || !Number.isFinite(birth)) {
      return toast("Заполни рост, вес и год рождения.");
    }

    const age = Math.max(16, new Date().getFullYear() - birth);
    const targetWeightRaw = String(fd.get("target_weight_kg") || "").trim();
    const targetMonthsRaw = String(fd.get("target_months") || "").trim();
    const targetWeight = targetWeightRaw ? parseLocaleNum(targetWeightRaw) : null;
    const targetMonths = targetMonthsRaw ? parseLocaleNum(targetMonthsRaw) : null;
    const goalNote = String(fd.get("goal_note") || "").trim() || null;
    const healthStory = String(fd.get("health_story") || "").trim();
    const onboardMed = healthStory ? analyzeMedicalProfile(healthStory, "", "", "calm") : null;
    const calc = calculateMifflinTargets({
      sex,
      age,
      height_cm: height,
      weight_kg: weight,
      activity_level: activity,
      goal_mode: goal,
      target_weight_kg: targetWeight != null && Number.isFinite(targetWeight) ? targetWeight : null,
      target_months: targetMonths != null && Number.isFinite(targetMonths) ? targetMonths : null,
      medical_flags: onboardMed?.flags ?? null,
      health_state: "calm",
    });
    try {
      await client.profileSave({
        display_name: fd.get("display_name"),
        sex,
        height_cm: height,
        weight_kg: weight,
        birth_year: birth,
        onboarding_complete: true,
      });
      await client.settingsSave({
        kcal_target: calc.kcal_target,
        maintenance_kcal: calc.maintenance_kcal,
        protein_g: calc.protein_g,
        fat_g: calc.fat_g,
        carbs_g: calc.carbs_g,
        water_goal_ml: calc.water_goal_ml,
        steps_goal_min: calc.recommended_steps_min,
        steps_goal_max: calc.recommended_steps_max,
        activity_level: activity,
        goal_mode: goal,
        target_weight_kg: targetWeight != null && Number.isFinite(targetWeight) ? targetWeight : null,
        target_months: targetMonths != null && Number.isFinite(targetMonths) ? targetMonths : null,
        goal_note: goalNote,
        ...(healthStory ? { module_medical: true } : {}),
        module_cycle: sex === "female",
      });
      if (healthStory) {
        await client.saveHealthProfile({ medical_conditions: healthStory });
      }
      state.me = await client.me();
      state.healthProfile = state.me.health_profile || null;
      await refreshDay();
      render();
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    }
  };
}

function bindShell() {
  bindInstallActions();
  // Navigation tabs
  app.querySelectorAll<HTMLButtonElement>("[data-tab]").forEach((btn) => {
    btn.onclick = async () => {
      const next = (btn.dataset.tab as Tab) || "today";
      state.tab = next;
      state.uiVisualSeed = Math.floor(Math.random() * 1_000_000);
      try {
        if (next === "progress") state.history = await client.history(state.historyDays);
        if (next === "profile") {
          const [hp, markers] = await Promise.all([
            client.healthProfile(),
            client.medicalMarkers().catch(() => ({ markers: [] })),
          ]);
          state.healthProfile = hp.profile;
          state.medicalMarkers = markers.markers || [];
        }
        if (next === "workouts") {
          const [planRes, weatherRes] = await Promise.all([
            client.planGet(),
            client.weather().catch(() => null),
          ]);
          state.plan = planRes.plan;
          state.planToday = planRes.today ?? state.me?.today ?? null;
          state.dayOverride = planRes.day_override ?? null;
          state.weather = weatherRes;
        }
      } catch (err) {
        toast(err instanceof Error ? err.message : ru.errorGeneric);
      }
      render();
      if (next === "workouts") {
        setTimeout(() => {
          document.getElementById("today-workout-card")?.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 60);
      }
    };
  });

  // Date strip navigation
  app.querySelectorAll<HTMLButtonElement>("[data-pick-date]").forEach((btn) => {
    btn.onclick = async () => {
      const d = btn.dataset.pickDate;
      if (!d) return;
      await refreshDay(d);
      render();
    };
  });
  app.querySelectorAll<HTMLButtonElement>("[data-shift-date]").forEach((btn) => {
    btn.onclick = async () => {
      const delta = Number(btn.dataset.shiftDate || 0);
      const next = addDaysIso(state.selectedDate, delta);
      const todayIso = state.summary?.today || state.selectedDate;
      if (next > todayIso) return;
      await refreshDay(next);
      render();
    };
  });
  app.querySelector<HTMLInputElement>("#date-calendar-input")?.addEventListener("change", async (e) => {
    const val = (e.currentTarget as HTMLInputElement).value;
    if (val) {
      await refreshDay(val);
      render();
    }
  });

  // Open capture/sheets (direct file inputs are handled synchronously for iOS Safari!)
  ["#quick-gallery-input", "#quick-camera-input"].forEach((sel) => {
    app.querySelector<HTMLInputElement>(sel)?.addEventListener("change", async (e) => {
      const input = e.currentTarget as HTMLInputElement;
      const file = input.files?.[0];
      input.value = "";
      if (file) await handleSelectedPhotoFile(file);
    });
  });

  app.querySelectorAll<HTMLButtonElement>("[data-open]").forEach((btn) => {
    btn.onclick = async () => {
      const kind = btn.dataset.open;
      if (kind === "coach_chat") {
        if (state.me?.settings?.module_coach === false) {
          toast("Модуль «Коуч» выключен в профиле");
          return;
        }
        state.sheet = "coach_chat";
        render();
        scrollCoachChatToBottom();
        try {
          const res = await client.coachChatGet();
          state.coachMessages = res.messages || [];
        } catch (err) {
          toast(err instanceof Error ? err.message : ru.errorGeneric);
        }
        render();
        scrollCoachChatToBottom();
        return;
      }
      if (kind === "favorites") {
        state.favorites = (await client.favorites().catch(() => ({ favorites: [] }))).favorites || [];
      }
      if (kind === "exercise") {
        state.sheetVariantSeed = Math.floor(Math.random() * 1_000_000);
      }
      state.sheet = kind as SheetType;
      render();
    };
  });

  app.querySelectorAll<HTMLElement>("[data-close-sheet]").forEach((el) => {
    el.addEventListener("click", (event) => {
      if (event.target === el || (event.currentTarget as HTMLElement).tagName === "BUTTON") {
        clearPhotoPreview();
        clearCoachPhotoPreview();
        state.sheet = null;
        render();
      }
    });
  });
  app.querySelector("[data-sheet-card]")?.addEventListener("click", (e) => e.stopPropagation());

  // Photo sheet controls
  app.querySelectorAll<HTMLButtonElement>("[data-photo-mode]").forEach((btn) => {
    btn.onclick = () => {
      state.photoComment = app.querySelector<HTMLTextAreaElement>("#photo-comment")?.value ?? state.photoComment;
      state.photoMode = (btn.dataset.photoMode as typeof state.photoMode) || "auto";
      render();
    };
  });
  app.querySelector("#photo-gallery-btn")?.addEventListener("click", () => app.querySelector<HTMLInputElement>("#photo-gallery")?.click());
  app.querySelector("#photo-camera-btn")?.addEventListener("click", () => app.querySelector<HTMLInputElement>("#photo-camera")?.click());
  app.querySelector("#photo-clear-btn")?.addEventListener("click", () => {
    clearPhotoPreview();
    render();
  });
  ["#photo-gallery", "#photo-camera"].forEach((sel) => {
    app.querySelector<HTMLInputElement>(sel)?.addEventListener("change", async (e) => {
      const input = e.currentTarget as HTMLInputElement;
      const file = input.files?.[0];
      input.value = "";
      if (file) await handleSelectedPhotoFile(file);
    });
  });
  app.querySelectorAll<HTMLButtonElement>("[data-pre-chip]").forEach((btn) => {
    btn.onclick = () => {
      state.photoComment = app.querySelector<HTMLTextAreaElement>("#photo-comment")?.value ?? state.photoComment;
      const chip = btn.dataset.preChip || "";
      if (state.selectedChips.includes(chip)) {
        state.selectedChips = state.selectedChips.filter((c) => c !== chip);
      } else {
        state.selectedChips = [...state.selectedChips, chip];
      }
      render();
    };
  });
  app.querySelector("#photo-voice-btn")?.addEventListener("click", () => {
    if (!canListen()) return toast("Голос в этом браузере недоступен.");
    const baseComment = String(app.querySelector<HTMLTextAreaElement>("#photo-comment")?.value ?? state.photoComment).trim();
    listenRu(
      (txt) => {
        state.photoComment = [baseComment, txt].filter(Boolean).join(" ");
        const area = app.querySelector<HTMLTextAreaElement>("#photo-comment");
        if (area) area.value = state.photoComment;
      },
      () => {
        render();
      },
    );
  });
  app.querySelector("#photo-analyze-btn")?.addEventListener("click", () => runPhotoAnalyze(false));
  app.querySelector("#photo-quick-btn")?.addEventListener("click", () => runPhotoAnalyze(true));

  // Text / Voice analyze
  app.querySelector("#text-go")?.addEventListener("click", async () => {
    state.textValue = app.querySelector<HTMLTextAreaElement>("#text-value")?.value || "";
    if (!state.textValue.trim()) return toast("Напиши, что ты съел(а).");
    state.aiBusyLabel = ru.aiWorkingTitle;
    render();
    try {
      const draft = await client.analyzeText(state.textValue, state.sheet === "voice" ? "voice" : "text");
      if (!draft.items?.length) {
        toast("Не разобрал блюда. Напиши чуть конкретнее.");
        return;
      }
      state.draft = draft;
      state.baseDraftItems = JSON.parse(JSON.stringify(draft.items || []));
      state.fractionPct = 100;
      state.recalcText = "";
      state.mealType = smartDefaultMealType();
      state.sheet = "review";
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    } finally {
      state.aiBusyLabel = null;
      render();
    }
  });
  app.querySelector("#listen")?.addEventListener("click", () => {
    if (!canListen()) return toast("Голос в этом браузере недоступен — напиши текстом.");
    state.listening = true;
    render();
    listenRu(
      (text) => {
        state.textValue = text;
      },
      () => {
        state.listening = false;
        render();
      },
    );
  });

  // Review sheet: fast text recalc WITHOUT re-sending photo
  app.querySelector("#recalc-voice-btn")?.addEventListener("click", () => {
    if (!canListen()) return toast("Голос в этом браузере недоступен.");
    listenRu(
      (txt) => {
        state.recalcText = txt;
        render();
      },
      () => {},
    );
  });
  app.querySelector("#recalc-go-btn")?.addEventListener("click", async () => {
    const text = app.querySelector<HTMLInputElement>("#recalc-input")?.value?.trim() || "";
    if (!text || !state.draft?.items?.length) return toast("Опиши, что поправить.");
    state.recalcText = text;
    state.aiBusyLabel = ru.aiRecalcTitle;
    render();
    try {
      const res = await client.recalcDraft(state.draft.items, text);
      state.draft = { ...state.draft, items: res.items, total: res.total, notes: res.notes };
      state.baseDraftItems = JSON.parse(JSON.stringify(res.items || []));
      state.fractionPct = 100;
      state.recalcText = "";
      toast("Правка применена");
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    } finally {
      state.aiBusyLabel = null;
      render();
    }
  });

  // Quick oil buttons in review
  app.querySelectorAll<HTMLButtonElement>("[data-oil-action]").forEach((btn) => {
    btn.onclick = () => {
      if (!state.draft?.items) return;
      const action = btn.dataset.oilAction;
      let items = state.draft.items.filter((it: any) => !/масло растительное/i.test(it.name));
      if (action === "0.5") items.push(createOilItem(0.5));
      else if (action === "1") items.push(createOilItem(1));
      state.draft.items = items;
      state.baseDraftItems = JSON.parse(JSON.stringify(items));
      state.fractionPct = 100;
      render();
    };
  });

  // Eaten fraction selector
  app.querySelectorAll<HTMLButtonElement>("[data-fraction]").forEach((btn) => {
    btn.onclick = () => {
      const pctVal = Number(btn.dataset.fraction || 100);
      state.fractionPct = pctVal;
      if (state.baseDraftItems.length) {
        state.draft.items = state.baseDraftItems.map((it) => applyPortionMath(it, (it.grams * pctVal) / 100));
      }
      render();
    };
  });

  // Variant profile chips (lean / medium / fatty / cottage %)
  app.querySelectorAll<HTMLButtonElement>("[data-variant-idx]").forEach((btn) => {
    btn.onclick = () => {
      const i = Number(btn.dataset.variantIdx);
      const variant = btn.dataset.variant || "";
      if (!state.draft?.items?.[i]) return;
      state.draft.items[i] = applyVariantProfile(state.draft.items[i], variant);
      state.baseDraftItems = JSON.parse(JSON.stringify(state.draft.items));
      render();
    };
  });

  // Remove item from draft
  app.querySelectorAll<HTMLButtonElement>("[data-draft-del]").forEach((btn) => {
    btn.onclick = () => {
      const i = Number(btn.dataset.draftDel);
      state.draft.items.splice(i, 1);
      state.baseDraftItems = JSON.parse(JSON.stringify(state.draft.items));
      render();
    };
  });

  // Sync name edits live so chip clicks never lose renamed items
  app.querySelectorAll<HTMLInputElement>("[data-draft-name]").forEach((input) => {
    input.oninput = () => {
      const i = Number(input.dataset.draftName);
      if (state.draft?.items?.[i]) state.draft.items[i].name = input.value;
      if (state.baseDraftItems[i]) state.baseDraftItems[i].name = input.value;
    };
  });

  // Live gram edits inside review sheet (sync baseDraftItems too!)
  app.querySelectorAll<HTMLInputElement>("[data-draft-grams]").forEach((input) => {
    const recalc = () => {
      const i = Number(input.dataset.draftGrams);
      const g = parseGrams(input.value);
      if (!g || !state.draft?.items?.[i]) return;
      const next = applyPortionMath(state.draft.items[i], g);
      state.draft.items[i] = next;
      const factor = state.fractionPct > 0 ? state.fractionPct / 100 : 1;
      if (state.baseDraftItems[i]) {
        state.baseDraftItems[i] = applyPortionMath(next, Math.round((g / factor) * 10) / 10);
      }
      const macros = app.querySelector(`[data-draft-macros="${i}"]`);
      if (macros) macros.innerHTML = `${kbjuLine(next)} ${sourceBadge(next.source)}`;
      const totalEl = app.querySelector("[data-draft-total]");
      if (totalEl) totalEl.textContent = kbjuLine(roundTotals(sumItems(state.draft.items)));
    };
    input.oninput = recalc;
    input.onchange = recalc;
  });

  // Save draft to diary (with offline queue fallback!)
  app.querySelector("#save-draft")?.addEventListener("click", async () => {
    const items = (state.draft?.items || []).map((item: any, i: number) => {
      const grams = parseGrams(app.querySelector<HTMLInputElement>(`[data-draft-grams="${i}"]`)?.value || "") || item.grams;
      const name = capitalizeDishName(app.querySelector<HTMLInputElement>(`[data-draft-name="${i}"]`)?.value || item.name);
      const scaled = applyPortionMath(item, grams);
      return { ...scaled, name, ai_name: item.name, ai_grams: item.grams, ai_kcal: item.kcal };
    });
    if (!items.length || items.some((it: any) => !(it.grams > 0))) return toast("Добавь хотя бы одно блюдо с весом больше нуля.");
    const mealType = app.querySelector<HTMLSelectElement>("#meal-type")?.value || state.mealType;
    const payload = {
      date: state.selectedDate,
      meal_type: mealType,
      source: state.draft.source || "manual",
      raw_input: state.draft.raw_input || "",
      model: state.draft.model || null,
      items,
    };
    try {
      await client.saveMeal(payload);
      state.sheet = null;
      state.draft = null;
      await refreshDay();
      toast("Записал в дневник");
    } catch {
      if (!navigator.onLine && state.me?.user?.id) {
        enqueueAction(state.me.user.id, { kind: "meal", path: "/api/meals", method: "POST", body: payload });
        state.sheet = null;
        state.draft = null;
        toast("Нет сети — сохранил в очередь");
      } else {
        toast(ru.errorGeneric);
      }
    }
    render();
  });

  // Favorites sheet actions
  app.querySelectorAll<HTMLButtonElement>("[data-use-fav]").forEach((btn) => {
    btn.onclick = async () => {
      const fav = state.favorites.find((f) => f.id === Number(btn.dataset.useFav));
      if (!fav) return;
      await client.saveMeal({
        date: state.selectedDate,
        meal_type: fav.meal_type || smartDefaultMealType(),
        source: "repeat",
        raw_input: fav.title,
        items: fav.items,
      });
      state.sheet = null;
      await refreshDay();
      toast(`Добавлено: ${fav.title}`);
      render();
    };
  });
  app.querySelectorAll<HTMLButtonElement>("[data-del-fav]").forEach((btn) => {
    btn.onclick = async () => {
      const res = await client.deleteFavorite(Number(btn.dataset.delFav));
      state.favorites = res.favorites || [];
      render();
    };
  });

  // Health state toggle (calm / flare)
  app.querySelectorAll<HTMLButtonElement>("[data-health-state]").forEach((btn) => {
    btn.onclick = async () => {
      const next = btn.dataset.healthState === "flare" ? "flare" : "calm";
      if (state.me?.settings?.health_state === next) return;
      try {
        const res = await client.settingsSave({ health_state: next });
        state.me.settings = res.settings;
        toast(next === "flare" ? "Включён щадящий режим (обострение)" : "Режим: спокойно");
        state.advice = "";
        if (state.summary) state.summary.advice = null;
        state.plan = null;
        state.history = null;
        render();
        if (state.me?.settings?.module_coach !== false && !state.me?.settings?.coach_manual_only) {
          void fetchCoachAdvice(true);
        }
      } catch (err) {
        toast(err instanceof Error ? err.message : ru.errorGeneric);
      }
    };
  });

  // Protein booster 1-tap instant save (zero AI tokens!)
  app.querySelectorAll<HTMLButtonElement>("[data-add-booster]").forEach((btn) => {
    btn.onclick = async () => {
      const s = state.me?.settings || {};
      const remaining = {
        kcal: Number(state.summary?.remaining?.kcal || 0),
        protein_g: Math.max(0, Number(state.summary?.remaining?.protein_g || 25)),
        fat_g: Number(state.summary?.remaining?.fat_g || 0),
        carbs_g: Number(state.summary?.remaining?.carbs_g || 0),
      };
      const list = suggestTopUps(remaining, s.goal_mode || "lose", state.healthProfile, null, s.health_state || "calm").items;
      const b = list[Number(btn.dataset.addBooster)];
      if (!b) return;
      btn.disabled = true;
      try {
        await client.saveMeal({
          date: state.selectedDate,
          meal_type: "snack",
          source: "manual",
          raw_input: b.name,
          items: [
            {
              name: b.name,
              grams: b.grams,
              kcal: b.kcal,
              protein_g: b.protein_g,
              fat_g: b.fat_g,
              carbs_g: b.carbs_g,
              fiber_g: 0,
              per_100g: {
                kcal: Math.round((b.kcal * 100) / b.grams),
                protein_g: Math.round((b.protein_g * 1000) / b.grams) / 10,
                fat_g: Math.round((b.fat_g * 1000) / b.grams) / 10,
                carbs_g: Math.round((b.carbs_g * 1000) / b.grams) / 10,
                fiber_g: 0,
              },
              source: "catalog",
              confidence: 1,
            },
          ],
        });
        state.sheet = null;
        await refreshDay();
        toast(`Добавлено: ${b.name}`);
      } catch (err) {
        toast(err instanceof Error ? err.message : ru.errorGeneric);
      } finally {
        btn.disabled = false;
        render();
      }
    };
  });

  // Diary inline edits & repeat/favorite
  const findDiaryItem = (id: number) => {
    for (const meal of state.summary?.meals || []) {
      const item = (meal.items || []).find((row: any) => row.id === id);
      if (item) return { meal, item };
    }
    return null;
  };
  const refreshDiaryTotals = () => {
    const meals = state.summary?.meals || [];
    for (const meal of meals) {
      const el = app.querySelector(`[data-meal-kcal="${meal.id}"]`);
      if (el) el.textContent = kbjuLine(roundTotals(sumItems(meal.items || [])));
    }
    const dayEl = app.querySelector("[data-day-kcal]");
    if (dayEl) dayEl.textContent = kbjuLine(roundTotals(sumItems(meals.flatMap((m: any) => m.items || []))));
  };
  app.querySelectorAll<HTMLInputElement>("[data-grams]").forEach((input) => {
    const commit = async (silentRender = false) => {
      const grams = parseGrams(input.value);
      if (!grams) return toast("Вес должен быть больше нуля");
      await client.patchItem(Number(input.dataset.grams), { grams });
      if (!silentRender) {
        await refreshDay();
        render();
      } else {
        // Update summary silently so mobile keyboard stays open while typing!
        state.summary = await client.summary(state.selectedDate);
        refreshDiaryTotals();
      }
    };
    input.oninput = () => {
      const grams = parseGrams(input.value);
      const found = findDiaryItem(Number(input.dataset.grams));
      if (!grams || !found) return;
      Object.assign(found.item, applyPortionMath(found.item, grams));
      const macros = app.querySelector(`[data-item-macros="${found.item.id}"]`);
      if (macros) macros.innerHTML = `${kbjuLine(found.item)} ${sourceBadge(found.item.source)}`;
      refreshDiaryTotals();
      const key = String(input.dataset.grams);
      const prev = gramTimers.get(key);
      if (prev) window.clearTimeout(prev);
      gramTimers.set(key, window.setTimeout(() => commit(true).catch(() => toast(ru.errorGeneric)), 500));
    };
    input.onchange = () => {
      const key = String(input.dataset.grams);
      const prev = gramTimers.get(key);
      if (prev) window.clearTimeout(prev);
      commit(false).catch(() => toast(ru.errorGeneric));
    };
  });
  app.querySelectorAll<HTMLTextAreaElement>("textarea.auto-resize").forEach((ta) => {
    const resize = () => {
      ta.style.height = "auto";
      ta.style.height = `${Math.max(36, ta.scrollHeight)}px`;
    };
    resize();
    ta.addEventListener("input", resize);
  });
  app.querySelectorAll<HTMLSelectElement>("[data-meal-type-edit]").forEach((sel) => {
    sel.onchange = async () => {
      try {
        await client.patchMeal(Number(sel.dataset.mealTypeEdit), { meal_type: sel.value, date: state.selectedDate });
        await refreshDay();
        render();
      } catch (err) {
        toast(err instanceof Error ? err.message : ru.errorGeneric);
      }
    };
  });
  app.querySelectorAll<HTMLInputElement>("[data-meal-time-edit]").forEach((input) => {
    input.onchange = async () => {
      const timeVal = input.value;
      const dateVal = input.dataset.mealDate || state.selectedDate;
      if (!/^\d{2}:\d{2}$/.test(timeVal)) return;
      const [hh, mm] = timeVal.split(":").map(Number);
      const cutoffH = Number(state.me?.settings?.day_cutoff_hour || 0);
      const cutoffM = Number(state.me?.settings?.day_cutoff_min || 0);
      const cutoffTotal = cutoffH * 60 + cutoffM;
      const effectiveDate = cutoffTotal > 0 && hh * 60 + mm < cutoffTotal ? addDaysIso(dateVal, 1) : dateVal;
      const [y, m, d] = effectiveDate.split("-").map(Number);
      const dt = new Date(y, m - 1, d, hh, mm, 0);
      try {
        await client.patchMeal(Number(input.dataset.mealTimeEdit), { eaten_at: dt.toISOString(), date: dateVal });
        await refreshDay();
        render();
      } catch (err) {
        toast(err instanceof Error ? err.message : ru.errorGeneric);
      }
    };
  });
  app.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("[data-name]").forEach((input) => {
    input.onchange = async () => {
      const name = capitalizeDishName(input.value);
      if (!name) return toast("Название не должно быть пустым");
      input.value = name;
      await client.patchItem(Number(input.dataset.name), { name });
      await refreshDay();
      render();
    };
  });
  app.querySelectorAll<HTMLButtonElement>("[data-del-item]").forEach((btn) => {
    btn.onclick = async () => {
      if (!confirm("Убрать этот ингредиент из приёма?")) return;
      await client.deleteItem(Number(btn.dataset.delItem));
      await refreshDay();
      render();
    };
  });
  app.querySelectorAll<HTMLButtonElement>("[data-del-meal]").forEach((btn) => {
    btn.onclick = async () => {
      const id = Number(btn.dataset.delMeal);
      if (state.deleteConfirmMealId !== id) {
        state.deleteConfirmMealId = id;
        render();
        return;
      }
      state.deleteConfirmMealId = null;
      await client.deleteMeal(id, state.selectedDate);
      await refreshDay();
      render();
    };
  });
  app.querySelectorAll<HTMLButtonElement>("[data-repeat-meal]").forEach((btn) => {
    btn.onclick = async () => {
      const meal = (state.summary?.meals || []).find((m: any) => m.id === Number(btn.dataset.repeatMeal));
      if (!meal) return;
      const targetToday = state.summary?.today || state.selectedDate;
      await client.saveMeal({
        date: targetToday,
        meal_type: meal.meal_type,
        source: "repeat",
        raw_input: "Повтор из дневника",
        items: meal.items,
      });
      await refreshDay(targetToday);
      toast("Повторил сегодня");
      render();
    };
  });
  app.querySelectorAll<HTMLButtonElement>("[data-fav-meal]").forEach((btn) => {
    btn.onclick = async () => {
      const meal = (state.summary?.meals || []).find((m: any) => m.id === Number(btn.dataset.favMeal));
      if (!meal?.items?.length) return;
      const title = meal.items.map((it: any) => it.name).join(" + ").slice(0, 70);
      await client.saveFavorite(title, meal.meal_type, meal.items);
      toast("Добавлено в избранное");
    };
  });

  // Water quick buttons
  app.querySelectorAll<HTMLButtonElement>("[data-water-add]").forEach((btn) => {
    btn.onclick = async () => {
      const add_ml = Number(btn.dataset.waterAdd || 0);
      try {
        const res = await client.saveWater({ date: state.selectedDate, add_ml });
        state.summary.water_ml = res.ml;
      } catch {
        if (!navigator.onLine && state.me?.user?.id) {
          enqueueAction(state.me.user.id, { kind: "water", path: "/api/water", method: "POST", body: { date: state.selectedDate, add_ml } });
          state.summary.water_ml = Math.max(0, Number(state.summary.water_ml || 0) + add_ml);
          toast("Сохранено офлайн");
        }
      }
      render();
    };
  });

  // Cycle phase quick selector
  app.querySelectorAll<HTMLButtonElement>("[data-cycle-phase]").forEach((btn) => {
    btn.onclick = async () => {
      const phase = btn.dataset.cyclePhase || "unknown";
      const res = await client.saveCycle({ date: state.selectedDate, phase });
      state.summary.cycle = res.cycle;
      toast("Фаза цикла сохранена");
      render();
    };
  });

  // Weight & Steps (reject empty input so steps are never silently wiped to 0!)
  app.querySelector<HTMLFormElement>("#weight-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const raw = String(new FormData(e.currentTarget as HTMLFormElement).get("weight") || "").trim();
    const value = parseLocaleNum(raw);
    if (!raw || !Number.isFinite(value) || value < 30 || value > 300) return toast("Укажи вес в кг (30–300).");
    try {
      await client.saveWeight(value, state.selectedDate);
      state.me = await client.me();
      state.history = null;
      await refreshDay();
      toast(`Вес ${value} кг записан`);
    } catch {
      if (!navigator.onLine && state.me?.user?.id) {
        enqueueAction(state.me.user.id, { kind: "weight", path: "/api/weights", method: "POST", body: { weight_kg: value, date: state.selectedDate } });
        toast("Нет сети — вес в очереди");
      } else {
        toast(ru.errorGeneric);
      }
    }
    render();
  });
  app.querySelector<HTMLFormElement>("#steps-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const raw = String(new FormData(e.currentTarget as HTMLFormElement).get("steps") || "").trim();
    const value = parseLocaleNum(raw);
    if (!raw || !Number.isFinite(value) || value < 0 || value > 120000) return toast("Введи число шагов.");
    try {
      await client.saveSteps(Math.round(value), state.selectedDate);
      await refreshDay();
      toast(`Шаги (${Math.round(value)}) записаны`);
    } catch {
      if (!navigator.onLine && state.me?.user?.id) {
        enqueueAction(state.me.user.id, { kind: "steps", path: "/api/steps", method: "POST", body: { steps: Math.round(value), date: state.selectedDate } });
        toast("Нет сети — шаги в очереди");
      } else {
        toast(ru.errorGeneric);
      }
    }
    render();
  });

  // Check-in scores (Energy, Mood, Soreness)
  app.querySelectorAll<HTMLButtonElement>("[data-score]").forEach((btn) => {
    btn.onclick = () => {
      const form = app.querySelector<HTMLFormElement>("#checkin-form");
      const name = btn.dataset.score || "";
      const field = form?.querySelector<HTMLInputElement>(`input[name="${name}"]`);
      if (field) field.value = btn.dataset.value || "3";
      form?.querySelectorAll(`[data-score="${name}"]`).forEach((el) => el.classList.remove("on"));
      btn.classList.add("on");
    };
  });
  app.querySelector<HTMLFormElement>("#checkin-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget as HTMLFormElement);
    const payload = {
      date: state.selectedDate,
      energy: Number(fd.get("energy")),
      mood: Number(fd.get("mood")),
      soreness: Number(fd.get("soreness")) || null,
      sleep_hours: fd.get("sleep_hours") ? Number(String(fd.get("sleep_hours")).replace(",", ".")) : null,
    };
    try {
      await client.checkinSave(payload);
      await refreshDay();
      toast(state.checkin ? "Самочувствие обновлено" : "Самочувствие отмечено");
    } catch {
      if (!navigator.onLine && state.me?.user?.id) {
        enqueueAction(state.me.user.id, { kind: "checkin", path: "/api/health/checkins", method: "POST", body: payload });
        toast("Сохранено в очередь");
      } else {
        toast(ru.errorGeneric);
      }
    }
    render();
  });

  // Coach refresh (forced)
  app.querySelector("#refresh-advice")?.addEventListener("click", () => fetchCoachAdvice(true));

  // Coach chat sheet handlers
  const coachInput = app.querySelector<HTMLTextAreaElement>("#coach-chat-input");
  if (coachInput) {
    coachInput.addEventListener("input", () => {
      state.coachDraftInput = coachInput.value;
    });
    coachInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        void sendCoachChatMessage(coachInput.value);
      }
    });
  }
  app.querySelector("#coach-chat-send")?.addEventListener("click", () => {
    const val = app.querySelector<HTMLTextAreaElement>("#coach-chat-input")?.value ?? state.coachDraftInput;
    void sendCoachChatMessage(val);
  });
  ["#coach-chat-camera", "#coach-chat-gallery"].forEach((sel) => {
    app.querySelector<HTMLInputElement>(sel)?.addEventListener("change", async (e) => {
      const input = e.currentTarget as HTMLInputElement;
      const file = input.files?.[0];
      input.value = "";
      if (file) await handleSelectedCoachPhotoFile(file);
    });
  });
  app.querySelector("#coach-chat-photo-clear")?.addEventListener("click", () => {
    clearCoachPhotoPreview();
    render();
  });
  app.querySelectorAll<HTMLButtonElement>("[data-coach-prompt]").forEach((btn) => {
    btn.onclick = () => void sendCoachChatMessage(btn.dataset.coachPrompt || "");
  });
  app.querySelector("#coach-chat-clear")?.addEventListener("click", async () => {
    try {
      await client.coachChatClear();
      state.coachMessages = [];
      toast("История чата очищена");
      render();
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    }
  });
  app.querySelector("#coach-voice-toggle")?.addEventListener("click", async () => {
    const nextVoice = !state.me?.settings?.advice_voice;
    try {
      const res = await client.settingsSave({ advice_voice: nextVoice });
      if (state.me) state.me.settings = res.settings;
      if (!nextVoice && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      toast(nextVoice ? "Озвучка ответов включена" : "Озвучка ответов выключена");
      render();
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    }
  });
  app.querySelector("#coach-chat-mic")?.addEventListener("click", () => {
    if (state.coachListening) {
      stopCoachRec?.();
      stopCoachRec = null;
      state.coachListening = false;
      render();
      return;
    }
    if (!canListen()) {
      return toast("Голосовой ввод недоступен в этом браузере — напиши текстом.");
    }
    const baseDraft = String(app.querySelector<HTMLTextAreaElement>("#coach-chat-input")?.value ?? state.coachDraftInput).trim();
    state.coachListening = true;
    render();
    stopCoachRec = listenRu(
      (txt) => {
        state.coachDraftInput = [baseDraft, txt.trim()].filter(Boolean).join(" ");
        const input = app.querySelector<HTMLTextAreaElement>("#coach-chat-input");
        if (input) input.value = state.coachDraftInput;
      },
      () => {
        stopCoachRec = null;
        state.coachListening = false;
        render();
        scrollCoachChatToBottom();
      },
    );
  });
  app.querySelectorAll<HTMLButtonElement>("[data-coach-apply-action]").forEach((btn) => {
    btn.onclick = () => {
      try {
        const parsed = JSON.parse(btn.dataset.coachApplyAction || "{}");
        void applyCoachAction(parsed);
      } catch {
        toast(ru.errorGeneric);
      }
    };
  });

  // Workouts
  app.querySelectorAll<HTMLButtonElement>("[data-venue-switch]").forEach((btn) => {
    btn.onclick = async () => {
      const venue = btn.dataset.venueSwitch;
      if (!venue || state.aiBusyLabel) return;
      const curVenue = state.me?.settings?.training_venue || "mixed";
      const curEquip = state.healthProfile?.equipment || state.me?.health_profile?.equipment || "walking_only";
      const nextEquipment = resolveEquipmentForVenue(venue, curEquip);
      if (curVenue === venue && curEquip === nextEquipment && state.plan) return;

      const venueNames: Record<string, string> = {
        gym: "Зал",
        home: "Дома",
        outdoor: "Улица",
        mixed: "Смешанный",
      };
      state.aiBusyLabel = "Перестраиваю план тренировок…";
      render();
      try {
        const stepsUpdate = computeStepsUpdateOnSwitch({ venue, equipment: nextEquipment }, false);
        await Promise.all([
          client.settingsSave({ training_venue: venue, ...(stepsUpdate || {}) }),
          client.saveHealthProfile({ equipment: nextEquipment }),
        ]);
        const [meRes, hpRes] = await Promise.all([
          client.me(),
          client.healthProfile().catch(() => ({ profile: null })),
        ]);
        state.me = meRes;
        state.healthProfile = hpRes.profile ?? meRes.health_profile ?? state.healthProfile;
        if (stepsUpdate) await refreshDay().catch(() => {});
        const planRes = await client.planMake();
        state.plan = planRes.plan;
        state.planToday = planRes.today ?? state.me?.today ?? state.planToday;
        state.selectedWorkoutDay = null;
        toast(`Площадка «${venueNames[venue] || venue}» сохранена, план обновлён`);
      } catch (err) {
        toast(err instanceof Error ? err.message : ru.errorGeneric);
      } finally {
        state.aiBusyLabel = null;
        render();
      }
    };
  });
  app.querySelectorAll<HTMLButtonElement>("[data-pace-switch]").forEach((btn) => {
    btn.onclick = async () => {
      const pace = btn.dataset.paceSwitch;
      if (!pace || state.aiBusyLabel) return;
      const curPace = state.healthProfile?.preferred_pace || state.me?.health_profile?.preferred_pace || "moderate";
      if (curPace === pace && state.plan) return;

      const paceNames: Record<string, string> = {
        gentle: "Лайт",
        moderate: "Рабочий",
        steady: "На максимум",
      };
      state.aiBusyLabel = "Перестраиваю план тренировок…";
      render();
      try {
        const stepsUpdate = computeStepsUpdateOnSwitch({ pace }, true);
        const [hpRes, settingsRes] = await Promise.all([
          client.saveHealthProfile({ preferred_pace: pace }),
          stepsUpdate ? client.settingsSave(stepsUpdate) : Promise.resolve(null),
        ]);
        const freshHp = hpRes?.profile ?? (await client.healthProfile().catch(() => ({ profile: null }))).profile;
        state.healthProfile = freshHp ?? { ...(state.healthProfile || {}), preferred_pace: pace };
        if (state.me?.health_profile) state.me.health_profile = state.healthProfile;
        if (settingsRes?.settings && state.me) {
          state.me.settings = settingsRes.settings;
          await refreshDay().catch(() => {});
        }
        const planRes = await client.planMake();
        state.plan = planRes.plan;
        state.planToday = planRes.today ?? state.me?.today ?? state.planToday;
        state.selectedWorkoutDay = null;
        toast(`Режим обновлён: ${paceNames[pace] || pace}`);
      } catch (err) {
        toast(err instanceof Error ? err.message : ru.errorGeneric);
      } finally {
        state.aiBusyLabel = null;
        render();
      }
    };
  });
  app.querySelectorAll<HTMLButtonElement>("[data-focus-switch]").forEach((btn) => {
    btn.onclick = async () => {
      const focus = btn.dataset.focusSwitch;
      if (!focus || state.aiBusyLabel) return;
      const curFocus = state.healthProfile?.training_focus || state.me?.health_profile?.training_focus || "full_body";
      if (curFocus === focus && state.plan) return;

      const focusNames: Record<string, string> = {
        full_body: "Всё тело",
        glutes_legs: "Ягодицы и ноги",
        chest_arms: "Грудь и руки",
        back_posture: "Спина и осанка",
        core_fatloss: "Живот и сушка",
        martial_arts: "Единоборства",
      };
      state.aiBusyLabel = "Перестраиваю план тренировок…";
      render();
      try {
        const hpRes = await client.saveHealthProfile({ training_focus: focus });
        const freshHp = hpRes?.profile ?? (await client.healthProfile().catch(() => ({ profile: null }))).profile;
        state.healthProfile = freshHp ?? { ...(state.healthProfile || {}), training_focus: focus };
        if (state.me?.health_profile) state.me.health_profile = state.healthProfile;
        const planRes = await client.planMake();
        state.plan = planRes.plan;
        state.planToday = planRes.today ?? state.me?.today ?? state.planToday;
        state.selectedWorkoutDay = null;
        toast(`Фокус цели обновлён: ${focusNames[focus] || focus}`);
      } catch (err) {
        toast(err instanceof Error ? err.message : ru.errorGeneric);
      } finally {
        state.aiBusyLabel = null;
        render();
      }
    };
  });
  app.querySelector("#make-plan")?.addEventListener("click", async () => {
    state.aiBusyLabel = "Собираю план движения…";
    render();
    try {
      const res = await client.planMake();
      state.plan = res.plan;
      state.planToday = res.today ?? state.me?.today ?? state.planToday;
      state.selectedWorkoutDay = null;
      toast(res.demo ? "План собран локально" : "План обновлён");
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    } finally {
      state.aiBusyLabel = null;
      render();
    }
  });
  app.querySelectorAll<HTMLButtonElement>("[data-select-workout-day]").forEach((btn) => {
    btn.onclick = () => {
      const idx = Number(btn.dataset.selectWorkoutDay);
      if (!Number.isFinite(idx)) return;
      state.selectedWorkoutDay = idx;
      render();
    };
  });
  app.querySelector<HTMLButtonElement>("[data-toggle-all-days]")?.addEventListener("click", () => {
    state.showAllWorkoutDays = !state.showAllWorkoutDays;
    render();
  });
  // Phase 5: cycle auto-phase controls, sync token, Vision screenshot import
  app.querySelector<HTMLButtonElement>("#cycle-start-today-btn")?.addEventListener("click", async () => {
    const todayIso = state.summary?.today || state.selectedDate;
    try {
      const res = await client.settingsSave({ cycle_last_start: todayIso });
      state.me.settings = res.settings;
      toast("Дата начала обновлена (день 1)");
      render();
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    }
  });
  app.querySelector<HTMLInputElement>("#cycle-hide-tips-chk")?.addEventListener("change", async (e) => {
    const checked = (e.currentTarget as HTMLInputElement).checked;
    try {
      const res = await client.settingsSave({ cycle_hide_tips: checked });
      state.me.settings = res.settings;
      render();
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    }
  });
  app.querySelector<HTMLInputElement>("#cycle-last-start-input")?.addEventListener("change", async (e) => {
    const val = (e.currentTarget as HTMLInputElement).value;
    try {
      const res = await client.settingsSave({ cycle_last_start: val || null });
      state.me.settings = res.settings;
      toast("Дата начала цикла сохранена");
      render();
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    }
  });
  app.querySelector<HTMLInputElement>("#cycle-length-input")?.addEventListener("change", async (e) => {
    const val = Number((e.currentTarget as HTMLInputElement).value || 28);
    try {
      const res = await client.settingsSave({ cycle_length: val });
      state.me.settings = res.settings;
      render();
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    }
  });
  app.querySelector<HTMLButtonElement>("#cycle-day-apply-btn")?.addEventListener("click", async () => {
    const input = app.querySelector<HTMLInputElement>("#cycle-day-quick-input");
    const day = Number(input?.value || 0);
    if (!day || day < 1 || day > 40) return toast("Укажи день цикла от 1 до 40");
    const todayIso = state.summary?.today || state.selectedDate;
    const start = startFromCycleDay(todayIso, day);
    try {
      const res = await client.settingsSave({ cycle_last_start: start });
      state.me.settings = res.settings;
      toast(`Сохранено: день ${day}`);
      render();
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    }
  });

  app.querySelector<HTMLButtonElement>("#sync-token-generate-btn")?.addEventListener("click", async () => {
    try {
      const res = await client.syncTokenCreate();
      state.syncTokenRaw = res.token;
      toast("Токен создан. Сохрани его в команду телефона.");
      render();
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    }
  });
  app.querySelector<HTMLInputElement>("#activity-screenshot-input")?.addEventListener("change", async (e) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    if (!validateImageFile(file)) return toast("Выбери изображение");
    state.aiBusyLabel = "Читаю скриншот активности…";
    render();
    try {
      const resized = await compressImage(file, 1024, 0.82, 450_000);
      const res = await client.analyzeActivity(resized);
      state.activityDraft = res.parsed;
      toast(res.demo ? "Демо-разбор готов, проверь цифры" : "Проверь данные перед сохранением");
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    } finally {
      state.aiBusyLabel = null;
      render();
    }
  });
  app.querySelector<HTMLButtonElement>("#activity-draft-cancel")?.addEventListener("click", () => {
    state.activityDraft = null;
    render();
  });
  app.querySelector<HTMLFormElement>("#activity-confirm-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget as HTMLFormElement);
    const numOrNull = (k: string) => {
      const raw = String(fd.get(k) || "").trim();
      return raw === "" ? null : Number(raw);
    };
    try {
      await client.saveActivityManual({
        date: String(fd.get("date") || state.selectedDate),
        steps: numOrNull("steps"),
        active_minutes: numOrNull("active_minutes"),
        resting_hr: numOrNull("resting_hr"),
        stress_score: numOrNull("stress_score"),
        sleep_minutes: numOrNull("sleep_minutes"),
        sleep_quality: numOrNull("sleep_quality"),
        source: "screenshot",
      });
      state.activityDraft = null;
      state.history = null;
      state.advice = "";
      await refreshDay();
      toast("Активность и сон сохранены");
      render();
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    }
  });

  // Phase 3: workouts rules accordion, weather override, exercise card & 1-tap swap
  app.querySelector<HTMLDetailsElement>("#week-rules-accordion")?.addEventListener("toggle", async (e) => {
    const el = e.currentTarget as HTMLDetailsElement;
    if (!el.open && !state.me?.settings?.week_rules_seen) {
      try {
        const res = await client.settingsSave({ week_rules_seen: true });
        state.me.settings = res.settings;
      } catch {
        // ignore non-critical UI pref error
      }
    }
  });
  app.querySelectorAll<HTMLButtonElement>("[data-weather-override]").forEach((btn) => {
    btn.onclick = async () => {
      const mode = btn.dataset.weatherOverride || "indoor_ice";
      try {
        const res = await client.workoutOverride({
          date: state.summary?.today || state.selectedDate,
          venue_override: mode === "clear" ? null : mode,
          reason: mode === "clear" ? "" : "Не иду на улицу / гололёд: домашний блок",
        });
        state.dayOverride = res.override;
        toast(mode === "clear" ? "Обычный план возвращён" : "Сегодня переключено на домашний блок");
        render();
      } catch (err) {
        toast(err instanceof Error ? err.message : ru.errorGeneric);
      }
    };
  });
  app.querySelectorAll<HTMLButtonElement>("[data-open-exercise]").forEach((btn) => {
    btn.onclick = () => {
      state.exerciseRef = {
        exerciseId: btn.dataset.openExercise || undefined,
        title: btn.dataset.exerciseTitle || undefined,
        weekStart: btn.dataset.weekStart || undefined,
        dayIndex: btn.dataset.dayIndex != null ? Number(btn.dataset.dayIndex) : undefined,
        itemId: btn.dataset.itemId || undefined,
      };
      state.sheetVariantSeed = Math.floor(Math.random() * 1_000_000);
      state.sheet = "exercise";
      render();
    };
  });
  app.querySelectorAll<HTMLButtonElement>("[data-swap-exercise]").forEach((btn) => {
    btn.onclick = async () => {
      try {
        const res = await client.workoutSwap({
          week_start: btn.dataset.weekStart || "",
          day_index: Number(btn.dataset.dayIndex ?? 0),
          item_id: btn.dataset.itemId || "",
          new_exercise_id: btn.dataset.swapExercise || "",
        });
        state.plan = res.plan;
        state.sheet = null;
        state.exerciseRef = null;
        toast("Заменили на более бережный вариант");
        render();
      } catch (err) {
        toast(err instanceof Error ? err.message : ru.errorGeneric);
      }
    };
  });
  app.querySelector<HTMLSelectElement>("#training-venue-select")?.addEventListener("change", async (e) => {
    const val = (e.currentTarget as HTMLSelectElement).value;
    try {
      const nextEquipment = resolveEquipmentForVenue(val, state.healthProfile?.equipment);
      const [settingsRes, hpRes] = await Promise.all([
        client.settingsSave({ training_venue: val }),
        client.saveHealthProfile({ equipment: nextEquipment }),
      ]);
      state.me.settings = settingsRes.settings;
      if (hpRes?.profile) {
        state.healthProfile = hpRes.profile;
      } else if (state.healthProfile) {
        state.healthProfile.equipment = nextEquipment;
      }
      const equipSelect = app.querySelector<HTMLSelectElement>('#health-form select[name="equipment"]');
      if (equipSelect) equipSelect.value = nextEquipment;
      state.plan = null;
      toast("Площадка и инвентарь сохранены");
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    }
  });
  app.querySelector<HTMLButtonElement>("#weather-city-save-btn")?.addEventListener("click", async () => {
    const input = app.querySelector<HTMLInputElement>("#weather-city-input");
    const city = input?.value.trim() || "";
    if (!city) return toast("Введи название города");
    try {
      const geo = await client.weatherCity(city);
      if (geo?.ok) {
        state.weather = await client.weather(geo.lat, geo.lon).catch(() => null);
        state.me = await client.me();
        toast(`Город сохранён: ${geo.city}`);
        render();
      } else {
        toast(geo?.error || "Не удалось найти город");
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    }
  });
  app.querySelector<HTMLButtonElement>("#weather-geo-btn")?.addEventListener("click", () => {
    if (!navigator.geolocation) return toast("Геолокация недоступна на устройстве");
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          state.weather = await client.weather(pos.coords.latitude, pos.coords.longitude);
          toast("Погода обновлена");
          render();
        } catch {
          toast("Не удалось получить погоду");
        }
      },
      () => toast("Нет доступа к геолокации. Введи город вручную."),
    );
  });

  app.querySelectorAll<HTMLButtonElement>("[data-workout-check]").forEach((btn) => {
    btn.onclick = async () => {
      const itemId = btn.dataset.workoutCheck || "";
      const weekStart = btn.dataset.weekStart || state.plan?.week_start || "";
      const dayIndex = Number(btn.dataset.dayIndex ?? 0);
      const dayDate = btn.dataset.dayDate || state.selectedDate;
      const workoutId = Number(btn.dataset.workoutId || 0);
      const nextDone = btn.dataset.done === "1";

      const prevChecks = state.plan?.checks ? [...state.plan.checks] : [];
      const prevLogs = state.plan?.logs ? state.plan.logs.map((l: any) => ({ ...l })) : [];

      if (state.plan) {
        const nextChecks = prevChecks.filter((c: any) => !(c.day_index === dayIndex && c.item_id === itemId));
        nextChecks.push({ week_start: weekStart, day_index: dayIndex, item_id: itemId, done: nextDone, updated_at: new Date().toISOString() });
        state.plan.checks = nextChecks;
        if (workoutId) {
          state.plan.logs = prevLogs.map((l: any) => (l.id === workoutId ? { ...l, completed: nextDone } : l));
        }
        render();
      }

      try {
        const res = await client.checkWorkout({ week_start: weekStart, day_index: dayIndex, item_id: itemId, done: nextDone, date: dayDate });
        if (state.plan) state.plan.checks = res.checks;
        if (workoutId) {
          await client.completeWorkout(workoutId, nextDone);
        }
        if (state.me?.settings?.module_missions !== false) state.habits = await client.habits(state.selectedDate);
        state.advice = "";
        if (state.summary) state.summary.advice = null;
        render();
      } catch (err) {
        if (state.plan) {
          state.plan.checks = prevChecks;
          state.plan.logs = prevLogs;
        }
        toast(err instanceof Error ? err.message : ru.errorGeneric);
        render();
      }
    };
  });

  // Progress tabs & interactive chart tooltips
  app.querySelectorAll<HTMLButtonElement>("[data-days]").forEach((btn) => {
    btn.onclick = async () => {
      state.historyDays = Number(btn.dataset.days) as 7 | 30;
      state.history = await client.history(state.historyDays);
      render();
    };
  });
  app.querySelectorAll<SVGElement>("[data-chart-tip]").forEach((el) => {
    const show = () => {
      const card = el.closest(".card");
      const box = card?.querySelector("[data-tip-box]");
      if (box) box.textContent = el.getAttribute("data-chart-tip") || "";
    };
    el.addEventListener("click", show);
    el.addEventListener("mouseenter", show);
    el.addEventListener("focus", show);
  });

  // Profile forms
  const syncProfileGoalMode = () => {
    const form = app.querySelector<HTMLFormElement>("#profile-form");
    if (!form) return;
    const weightEl = form.querySelector<HTMLInputElement>('input[name="weight_kg"]');
    const targetEl = form.querySelector<HTMLInputElement>('input[name="target_weight_kg"]');
    const goalEl = form.querySelector<HTMLSelectElement>('select[name="goal_mode"]');
    if (!weightEl || !targetEl || !goalEl) return;
    const w = parseLocaleNum(weightEl.value);
    const tw = parseLocaleNum(targetEl.value);
    const nextGoal = inferGoalMode(goalEl.value, Number.isFinite(w) ? w : null, Number.isFinite(tw) ? tw : null);
    if (goalEl.value !== nextGoal) goalEl.value = nextGoal;
  };
  app
    .querySelectorAll<HTMLInputElement>('#profile-form input[name="weight_kg"], #profile-form input[name="target_weight_kg"]')
    .forEach((inp) => {
      inp.addEventListener("input", syncProfileGoalMode);
      inp.addEventListener("change", syncProfileGoalMode);
    });

  app.querySelector<HTMLFormElement>("#profile-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    syncProfileGoalMode();
    const fd = new FormData(e.currentTarget as HTMLFormElement);
    const sexRaw = String(fd.get("sex") || "").trim();
    const weightVal = fd.get("weight_kg") ? parseLocaleNum(fd.get("weight_kg")) : null;
    const targetWeightRaw = String(fd.get("target_weight_kg") || "").trim();
    const targetWeightVal = targetWeightRaw ? parseLocaleNum(targetWeightRaw) : null;
    const goalMode = inferGoalMode(
      String(fd.get("goal_mode") || "lose"),
      weightVal != null && Number.isFinite(weightVal) ? weightVal : null,
      targetWeightVal != null && Number.isFinite(targetWeightVal) ? targetWeightVal : null,
    );
    try {
      await client.profileSave({
        display_name: fd.get("display_name"),
        ...(sexRaw ? { sex: sexRaw } : {}),
        birth_year: fd.get("birth_year") ? Number(fd.get("birth_year")) : null,
        height_cm: fd.get("height_cm") ? parseLocaleNum(fd.get("height_cm")) : null,
        weight_kg: weightVal,
      });
      await client.settingsSave({
        activity_level: fd.get("activity_level"),
        goal_mode: goalMode,
        target_weight_kg: targetWeightVal,
        target_months: String(fd.get("target_months") || "").trim() ? parseLocaleNum(fd.get("target_months")) : null,
        goal_note: String(fd.get("goal_note") || "").trim() || null,
      });
      state.me = await client.me();
      state.advice = "";
      state.history = null;
      state.plan = null;
      await refreshDay();
      toast("Профиль сохранён");
      render();
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    }
  });
  app.querySelector("#calc-mifflin-btn")?.addEventListener("click", async () => {
    const form = app.querySelector<HTMLFormElement>("#profile-form");
    if (!form) return;
    syncProfileGoalMode();
    const fd = new FormData(form);
    const height_cm = parseLocaleNum(fd.get("height_cm"));
    const weight_kg = parseLocaleNum(fd.get("weight_kg"));
    const birth = Number(fd.get("birth_year") || 1990);
    if (!Number.isFinite(height_cm) || !height_cm || !Number.isFinite(weight_kg) || !weight_kg) {
      return toast("Укажи рост и вес для расчёта.");
    }
    const targetWeightRaw = String(fd.get("target_weight_kg") || "").trim();
    const targetMonthsRaw = String(fd.get("target_months") || "").trim();
    const targetWeightVal = targetWeightRaw ? parseLocaleNum(targetWeightRaw) : null;
    const targetMonthsVal = targetMonthsRaw ? parseLocaleNum(targetMonthsRaw) : null;
    const s = state.me?.settings || {};
    const p = state.healthProfile || {};
    const med = buildMedicalGuidance(s, p, state.medicalMarkers || []);
    const sexRaw = String(fd.get("sex") || "").trim();
    const mifflinSex: "male" | "female" | "other" = sexRaw === "male" || sexRaw === "female" ? sexRaw : "other";
    const goalMode = inferGoalMode(
      String(fd.get("goal_mode") || "lose"),
      weight_kg,
      targetWeightVal != null && Number.isFinite(targetWeightVal) ? targetWeightVal : null,
    );
    const mifflinInput: MifflinExtendedInput = {
      sex: mifflinSex,
      age: Math.max(16, new Date().getFullYear() - birth),
      height_cm,
      weight_kg,
      activity_level: (fd.get("activity_level") as any) || "sedentary",
      goal_mode: goalMode,
      target_weight_kg: targetWeightVal != null && Number.isFinite(targetWeightVal) ? targetWeightVal : null,
      target_months: targetMonthsVal != null && Number.isFinite(targetMonthsVal) ? targetMonthsVal : null,
      steps_goal_min: s.steps_goal_min ?? null,
      training_venue: s.training_venue ?? null,
      equipment: p.equipment ?? null,
      preferred_pace: p.preferred_pace ?? null,
      medical_flags: med?.flags ?? null,
      health_state: s.health_state || "calm",
    };
    const calc = calculateMifflinTargets(mifflinInput);
    const settingsForm = app.querySelector<HTMLFormElement>("#settings-form");
    if (settingsForm) {
      (settingsForm.querySelector("[name=kcal_target]") as HTMLInputElement).value = String(calc.kcal_target);
      (settingsForm.querySelector("[name=maintenance_kcal]") as HTMLInputElement).value = String(calc.maintenance_kcal);
      (settingsForm.querySelector("[name=protein_g]") as HTMLInputElement).value = String(calc.protein_g);
      (settingsForm.querySelector("[name=fat_g]") as HTMLInputElement).value = String(calc.fat_g);
      (settingsForm.querySelector("[name=carbs_g]") as HTMLInputElement).value = String(calc.carbs_g);
      const waterEl = settingsForm.querySelector<HTMLInputElement>("[name=water_goal_ml]");
      if (waterEl) waterEl.value = String(calc.water_goal_ml);
      const stepsMinEl = settingsForm.querySelector<HTMLInputElement>("[name=steps_goal_min]");
      if (stepsMinEl) stepsMinEl.value = String(calc.recommended_steps_min);
      const stepsMaxEl = settingsForm.querySelector<HTMLInputElement>("[name=steps_goal_max]");
      if (stepsMaxEl) stepsMaxEl.value = String(calc.recommended_steps_max);
      settingsForm.scrollIntoView({ behavior: "smooth", block: "center" });
      settingsForm.classList.remove("card-highlight");
      void settingsForm.offsetWidth;
      settingsForm.classList.add("card-highlight");
      const extra = calc.pace_warning || calc.health_adjustments[0] || "";
      toast(
        `Рассчитано: ${calc.kcal_target} ккал · Б ${calc.protein_g} г · вода ${calc.water_goal_ml} мл · шаги ${calc.recommended_steps_min}–${calc.recommended_steps_max}.${extra ? ` ${extra}` : ""} Проверь и нажми «Сохранить».`,
      );
    }
  });
  app.querySelector<HTMLButtonElement>("#apply-activity-bridge-btn")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    const stepsMin = Number(btn.dataset.bridgeStepsMin || 0);
    const stepsMax = Number(btn.dataset.bridgeStepsMax || 0);
    if (!stepsMin || !stepsMax) return;

    const form = app.querySelector<HTMLFormElement>("#profile-form");
    const u = state.me?.user || {};
    const s = state.me?.settings || {};
    const p = state.healthProfile || {};
    const fd = form ? new FormData(form) : null;
    const height_cm = fd ? parseLocaleNum(fd.get("height_cm")) : Number(u.height_cm);
    const weight_kg = fd ? parseLocaleNum(fd.get("weight_kg")) : Number(u.weight_kg);
    const birth = Number((fd ? fd.get("birth_year") : u.birth_year) || 1990);
    if (!Number.isFinite(height_cm) || !height_cm || !Number.isFinite(weight_kg) || !weight_kg) {
      return toast("Укажи рост и вес.");
    }
    const targetWeightRaw = fd ? String(fd.get("target_weight_kg") || "").trim() : String(s.target_weight_kg ?? "");
    const targetMonthsRaw = fd ? String(fd.get("target_months") || "").trim() : String(s.target_months ?? "");
    const targetWeightVal = targetWeightRaw ? parseLocaleNum(targetWeightRaw) : null;
    const targetMonthsVal = targetMonthsRaw ? parseLocaleNum(targetMonthsRaw) : null;
    const sexRaw = fd ? String(fd.get("sex") || "").trim() : String(u.sex || "");
    const mifflinSex: "male" | "female" | "other" = sexRaw === "male" || sexRaw === "female" ? sexRaw : "other";
    const activityLevel = (fd ? (fd.get("activity_level") as any) : s.activity_level) || "sedentary";
    const goalMode = inferGoalMode(
      fd ? String(fd.get("goal_mode") || "lose") : String(s.goal_mode || "lose"),
      weight_kg,
      targetWeightVal != null && Number.isFinite(targetWeightVal) ? targetWeightVal : null,
    );
    const med = buildMedicalGuidance(s, p, state.medicalMarkers || []);
    const isFlare = s.health_state === "flare" || Boolean(med?.flags?.flareMode);
    const switchToGym = !isFlare;
    const nextVenue = switchToGym ? "gym" : s.training_venue || "mixed";
    const nextEquipment = switchToGym ? "gym" : p.equipment || "walking_only";

    const mifflinInput: MifflinExtendedInput = {
      sex: mifflinSex,
      age: Math.max(16, new Date().getFullYear() - birth),
      height_cm,
      weight_kg,
      activity_level: activityLevel,
      goal_mode: goalMode,
      target_weight_kg: targetWeightVal != null && Number.isFinite(targetWeightVal) ? targetWeightVal : null,
      target_months: targetMonthsVal != null && Number.isFinite(targetMonthsVal) ? targetMonthsVal : null,
      steps_goal_min: stepsMin,
      training_venue: nextVenue,
      equipment: nextEquipment,
      preferred_pace: p.preferred_pace ?? null,
      medical_flags: med?.flags ?? null,
      health_state: s.health_state || "calm",
    };
    const recalc = calculateMifflinTargets(mifflinInput);

    btn.disabled = true;
    try {
      const tasks: Array<Promise<any>> = [
        client.settingsSave({
          kcal_target: recalc.kcal_target,
          maintenance_kcal: recalc.maintenance_kcal,
          protein_g: recalc.protein_g,
          fat_g: recalc.fat_g,
          carbs_g: recalc.carbs_g,
          water_goal_ml: recalc.water_goal_ml,
          steps_goal_min: stepsMin,
          steps_goal_max: stepsMax,
          activity_level: activityLevel,
          goal_mode: goalMode,
          target_weight_kg: targetWeightVal != null && Number.isFinite(targetWeightVal) ? targetWeightVal : null,
          target_months: targetMonthsVal != null && Number.isFinite(targetMonthsVal) ? targetMonthsVal : null,
          ...(switchToGym && s.training_venue !== "gym" ? { training_venue: "gym" } : {}),
        }),
      ];
      if (switchToGym && p.equipment !== "gym") {
        tasks.push(client.saveHealthProfile({ equipment: "gym" }));
      }
      await Promise.all(tasks);
      const [meRes, hpRes] = await Promise.all([
        client.me(),
        client.healthProfile().catch(() => ({ profile: null })),
      ]);
      state.me = meRes;
      state.healthProfile = hpRes.profile ?? meRes.health_profile ?? state.healthProfile;
      state.advice = "";
      state.history = null;
      state.plan = null;
      await refreshDay();
      toast(
        `Применено: шаги ${stepsMin}–${stepsMax}${switchToGym ? ", площадка Зал" : ""}, норма ${recalc.kcal_target} ккал`,
      );
      render();
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
      btn.disabled = false;
    }
  });

  app.querySelector<HTMLFormElement>("#settings-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    const fd = new FormData(form);
    try {
      await client.settingsSave({
        kcal_target: Number(fd.get("kcal_target")),
        maintenance_kcal: Number(fd.get("maintenance_kcal")),
        protein_g: Number(fd.get("protein_g")),
        fat_g: Number(fd.get("fat_g")),
        carbs_g: Number(fd.get("carbs_g")),
        steps_goal_min: Number(fd.get("steps_goal_min")),
        steps_goal_max: Number(fd.get("steps_goal_max")),
        water_goal_ml: Number(fd.get("water_goal_ml")),
        theme: fd.get("theme"),
        ...(() => {
          const [ch, cm] = String(fd.get("day_cutoff") || "0:0").split(":").map(Number);
          return { day_cutoff_hour: ch || 0, day_cutoff_min: cm || 0 };
        })(),
        holiday_mode: form.querySelector<HTMLInputElement>("[name=holiday_mode]")?.checked,
      });
      state.me = await client.me();
      applyTheme(state.me.settings?.theme || "light");
      state.selectedDate = state.me.today || state.selectedDate;
      state.advice = "";
      state.history = null;
      state.plan = null;
      await refreshDay();
      toast("Нормы сохранены");
      render();
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    }
  });

  const saveModulesNow = async () => {
    const form = app.querySelector<HTMLFormElement>("#modules-form");
    if (!form) return;
    const checked = (n: string) => Boolean(form.querySelector<HTMLInputElement>(`[name=${n}]`)?.checked);
    try {
      await client.settingsSave({
        module_workouts: checked("module_workouts"),
        module_coach: checked("module_coach"),
        coach_manual_only: checked("coach_manual_only"),
        module_missions: checked("module_missions"),
        module_medical: checked("module_medical"),
        module_water: checked("module_water"),
        module_cycle: checked("module_cycle"),
        advice_voice: checked("advice_voice"),
      });
      state.me = await client.me();
      await refreshDay();
      toast("Сохранено");
      render();
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    }
  };
  app.querySelectorAll<HTMLInputElement>("#modules-form input[type=checkbox]").forEach((cb) => {
    cb.onchange = () => {
      saveModulesNow();
    };
  });
  app.querySelector<HTMLFormElement>("#modules-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    await saveModulesNow();
  });

  app.querySelector<HTMLFormElement>("#health-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget as HTMLFormElement);
    try {
      const saved = await client.saveHealthProfile({
        fitness_level: fd.get("fitness_level"),
        equipment: fd.get("equipment"),
        preferred_pace: fd.get("preferred_pace"),
        training_focus: fd.get("training_focus"),
        injuries: fd.get("injuries"),
        constraints_notes: fd.get("constraints_notes"),
        allergies: fd.get("allergies"),
        disliked_foods: fd.get("disliked_foods"),
        favorite_foods: fd.get("favorite_foods"),
        preferred_cuisines: fd.get("preferred_cuisines"),
      });
      state.healthProfile = saved.profile;
      state.advice = "";
      state.plan = null;
      await refreshDay();
      toast("Питание и ограничения сохранены");
      render();
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    }
  });

  // Medical block handlers
  app.querySelector<HTMLFormElement>("#med-conditions-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    const fd = new FormData(form);
    const saved = await client.saveHealthProfile({
      medical_conditions: fd.get("medical_conditions"),
      delete_lab_source: Boolean(form.querySelector<HTMLInputElement>("[name=delete_lab_source]")?.checked),
    });
    state.healthProfile = saved.profile;
    state.advice = "";
    state.plan = null;
    await refreshDay();
    toast("Медзаметки сохранены");
    render();
  });
  app.querySelector("#lab-upload-btn")?.addEventListener("click", () => app.querySelector<HTMLInputElement>("#lab-file-input")?.click());
  app.querySelector<HTMLInputElement>("#lab-file-input")?.addEventListener("change", async (e) => {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    (e.currentTarget as HTMLInputElement).value = "";
    if (!file) return;
    state.aiBusyLabel = ru.aiLabTitle;
    render();
    try {
      const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
      const payload = isPdf ? file : await compressImage(file, 1400, 0.85, 1_500_000);
      const res = await client.parseMedicalLab(payload, isPdf ? file.name : "lab.jpg");
      state.labDraft = res.markers || [];
      toast("Бланк разобран — проверьте и подтвердите таблицу");
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    } finally {
      state.aiBusyLabel = null;
      render();
    }
  });
  app.querySelector("#lab-add-manual-btn")?.addEventListener("click", () => {
    const today = state.me?.today || new Date().toISOString().slice(0, 10);
    state.labDraft = [...(state.labDraft || []), { name: "", value: "", unit: "", measured_at: today, reference_range: "", status: "normal" }];
    render();
  });
  app.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-lab-field]").forEach((el) => {
    const sync = () => {
      const idx = Number(el.dataset.labIdx);
      const field = el.dataset.labField || "";
      if (state.labDraft?.[idx]) state.labDraft[idx][field] = el.value;
    };
    el.oninput = sync;
    el.onchange = sync;
  });
  app.querySelectorAll<HTMLButtonElement>("[data-lab-remove]").forEach((btn) => {
    btn.onclick = () => {
      state.labDraft?.splice(Number(btn.dataset.labRemove), 1);
      render();
    };
  });
  app.querySelector("#lab-cancel-btn")?.addEventListener("click", () => {
    state.labDraft = null;
    render();
  });
  app.querySelector("#lab-confirm-save-btn")?.addEventListener("click", async () => {
    if (!state.labDraft?.length) return;
    try {
      const res = await client.saveMedicalMarkers(state.labDraft);
      state.medicalMarkers = res.markers || [];
      state.labDraft = null;
      state.advice = "";
      state.plan = null;
      await refreshDay();
      toast("Показатели подтверждены и сохранены");
      render();
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    }
  });
  app.querySelectorAll<HTMLButtonElement>("[data-del-marker]").forEach((btn) => {
    btn.onclick = async () => {
      const res = await client.deleteMedicalMarker(Number(btn.dataset.delMarker));
      state.medicalMarkers = res.markers || [];
      state.advice = "";
      state.plan = null;
      await refreshDay();
      render();
    };
  });

  // Cleanup days (two-step in-app confirmation with ruDate, no native window.confirm!)
  app.querySelector<HTMLFormElement>("#cleanup-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget as HTMLFormElement);
    const from = String(fd.get("from") || "");
    const to = String(fd.get("to") || from);
    if (!from || !to) return;
    const btn = app.querySelector<HTMLButtonElement>("#cleanup-submit-btn");
    const now = Date.now();
    if (now > cleanupConfirmUntil) {
      cleanupConfirmUntil = now + 5000;
      if (btn) btn.textContent = `Точно удалить ${ruDate(from)}–${ruDate(to)}?`;
      toast("Нажми ещё раз для подтверждения");
      window.setTimeout(() => {
        if (Date.now() >= cleanupConfirmUntil && btn) {
          btn.innerHTML = `${icons.trash(15)}<span>Удалить выбранные дни</span>`;
        }
      }, 5100);
      return;
    }
    cleanupConfirmUntil = 0;
    try {
      const res = await client.deleteDataRange(from, to);
      await refreshDay();
      toast(`Удалено приёмов: ${res.deleted_meals ?? 0}`);
      render();
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    }
  });

  // Password, export, logout
  app.querySelector<HTMLFormElement>("#password-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    const fd = new FormData(form);
    const current = fd.get("current_pin")?.toString() || "";
    const next = fd.get("next_pin")?.toString() || "";
    if (!current || !next) return toast("Укажи текущий и новый пароль");
    try {
      await client.pinSave(current, next);
      toast(ru.passwordSaved);
      form.reset();
    } catch (err) {
      toast(err instanceof Error ? err.message : ru.errorGeneric);
    }
  });
  app.querySelector("#logout")?.addEventListener("click", () => void doLogout());
  app.querySelector("#export-json")?.addEventListener("click", () => downloadExport("json"));
  app.querySelector("#export-csv")?.addEventListener("click", () => downloadExport("csv"));
}

async function downloadExport(format: "json" | "csv") {
  const response = await fetch(`/api/export?format=${format}`, { credentials: "include" });
  if (!response.ok) return toast("Не получилось выгрузить данные");
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = format === "csv" ? "smartcal.csv" : "smartcal.json";
  a.click();
  URL.revokeObjectURL(url);
}

boot();
