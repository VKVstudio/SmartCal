import { blobToDataUrl } from "./image";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function parse(response: Response) {
  const type = response.headers.get("content-type") || "";
  if (type.includes("application/json")) return response.json();
  return response.text();
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  const isSlowAi =
    path.startsWith("/api/analyze/") || path.startsWith("/api/coach/") || path.startsWith("/api/medical/parse");
  const timeoutMs = isSlowAi ? 65_000 : 25_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetch(path, { ...init, headers, credentials: "include", signal: controller.signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new ApiError("Сервер отвечает слишком долго. Проверь интернет и попробуй ещё раз.", 408);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
  const data = await parse(response);
  if (!response.ok) {
    let message: string;
    if (typeof data === "object" && data && "error" in data && (data as { error?: unknown }).error) {
      message = String((data as { error: string }).error);
    } else if (response.status === 403) {
      message =
        "Доступ заблокирован сетью или встроенным браузером (код 403). Попробуй открыть SmartCal напрямую в Safari/Chrome.";
    } else if (response.status === 413) {
      message = "Файл слишком большой (код 413). Попробуй выбрать другое фото.";
    } else if ([502, 503, 504, 520, 522, 524].includes(response.status)) {
      message = `Сервер временно не ответил (код ${response.status}). Попробуй ещё раз.`;
    } else {
      message = `Ошибка сервера (код ${response.status}). Попробуй ещё раз.`;
    }
    throw new ApiError(message, response.status);
  }
  return data as T;
}

export const client = {
  health: () => api<{ ok: boolean; demo_ai: boolean }>("/api/health"),
  accounts: () =>
    api<{ accounts: Array<{ username: string; display_name: string; onboarding_complete: boolean }> }>("/api/auth/accounts"),
  login: (username: string, pin: string) =>
    api<{ user: unknown }>("/api/auth/login", { method: "POST", body: JSON.stringify({ username, pin }) }),
  logout: () => api("/api/auth/logout", { method: "POST" }),
  me: () => api<any>("/api/auth/me"),
  summary: (date?: string) => api<any>(`/api/summary${date ? `?date=${encodeURIComponent(date)}` : ""}`),
  habits: (date?: string) => api<any>(`/api/habits${date ? `?date=${encodeURIComponent(date)}` : ""}`),
  history: (days: number) => api<any>(`/api/history?days=${days}`),
  analyzeText: (text: string, source: "text" | "voice") =>
    api<any>("/api/analyze/text", { method: "POST", body: JSON.stringify({ text, source }) }),
  analyzePhoto: async (file: Blob, comment: string, mode = "auto") => {
    const image = await blobToDataUrl(file);
    return api<any>("/api/analyze/photo", {
      method: "POST",
      body: JSON.stringify({ image, comment, mode }),
    });
  },
  recalcDraft: (items: unknown[], correction: string) =>
    api<any>("/api/analyze/recalc", { method: "POST", body: JSON.stringify({ items, correction }) }),
  saveMeal: (payload: unknown) => api<any>("/api/meals", { method: "POST", body: JSON.stringify(payload) }),
  patchMeal: (id: number, patch: { meal_type?: string; eaten_at?: string; date?: string }) =>
    api<any>(`/api/meals/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  deleteMeal: (id: number, date: string) => api(`/api/meals/${id}?date=${encodeURIComponent(date)}`, { method: "DELETE" }),
  patchItem: (id: number, patch: unknown) => api(`/api/meal-items/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  deleteItem: (id: number) => api(`/api/meal-items/${id}`, { method: "DELETE" }),
  saveWeight: (weight_kg: number, date?: string) =>
    api("/api/weights", { method: "POST", body: JSON.stringify({ weight_kg, date }) }),
  saveSteps: (steps: number, date?: string) =>
    api("/api/steps", { method: "POST", body: JSON.stringify({ steps, date }) }),
  saveWater: (payload: { date?: string; ml?: number; add_ml?: number }) =>
    api<{ date: string; ml: number }>("/api/water", { method: "POST", body: JSON.stringify(payload) }),
  saveCycle: (payload: { date?: string; phase: string; symptoms?: string; notes?: string }) =>
    api<any>("/api/cycle", { method: "POST", body: JSON.stringify(payload) }),
  favorites: () => api<{ favorites: any[] }>("/api/favorites"),
  saveFavorite: (title: string, meal_type: string, items: unknown[]) =>
    api<{ favorites: any[] }>("/api/favorites", { method: "POST", body: JSON.stringify({ title, meal_type, items }) }),
  deleteFavorite: (id: number) => api<{ favorites: any[] }>(`/api/favorites?id=${id}`, { method: "DELETE" }),
  settingsSave: (payload: unknown) => api<any>("/api/settings", { method: "PUT", body: JSON.stringify(payload) }),
  profileSave: (payload: unknown) => api<any>("/api/profile", { method: "PUT", body: JSON.stringify(payload) }),
  pinSave: (current_pin: string, next_pin: string) =>
    api("/api/auth/pin", { method: "POST", body: JSON.stringify({ current_pin, next_pin }) }),
  advice: (payload: { question?: string; force?: boolean; date?: string } = {}) =>
    api<any>("/api/coach/advice", { method: "POST", body: JSON.stringify(payload) }),
  coachChatGet: () => api<{ messages: any[] }>("/api/coach/chat"),
  coachChatSend: (message: string, imageDataUrl?: string | null) =>
    api<{ reply: string; action: any; messages: any[]; model: string; demo: boolean }>("/api/coach/chat", {
      method: "POST",
      body: JSON.stringify({ message, ...(imageDataUrl ? { image: imageDataUrl } : {}) }),
    }),
  coachChatClear: () => api<{ ok: boolean; messages: any[] }>("/api/coach/chat", { method: "DELETE" }),
  healthProfile: () => api<any>("/api/health/profile"),
  saveHealthProfile: (payload: unknown) => api<any>("/api/health/profile", { method: "PUT", body: JSON.stringify(payload) }),
  checkinGet: (date?: string) => api<any>(`/api/health/checkins${date ? `?date=${encodeURIComponent(date)}` : ""}`),
  checkinSave: (payload: unknown) => api<any>("/api/health/checkins", { method: "POST", body: JSON.stringify(payload) }),
  planGet: () => api<any>("/api/coach/plan"),
  planMake: () => api<any>("/api/coach/plan", { method: "POST" }),
  weather: (lat?: number, lon?: number) =>
    api<any>(`/api/weather${lat != null && lon != null ? `?lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lon))}` : ""}`),
  weatherCity: (city: string) => api<any>(`/api/weather?city=${encodeURIComponent(city)}`),
  workoutOverride: (payload: { date?: string; venue_override: string | null; reason?: string }) =>
    api<any>("/api/workouts/override", { method: "POST", body: JSON.stringify(payload) }),
  workoutSwap: (payload: { week_start: string; day_index: number; item_id: string; new_exercise_id: string }) =>
    api<any>("/api/workouts/swap", { method: "POST", body: JSON.stringify(payload) }),
  syncTokenGet: () => api<{ has_token: boolean; created_at: string | null }>("/api/sync/token"),
  syncTokenCreate: () => api<{ token: string; created_at: string }>("/api/sync/token", { method: "POST" }),
  analyzeActivity: (file: Blob) => {
    const form = new FormData();
    form.set("image", file, "activity.jpg");
    return api<any>("/api/analyze/activity", { method: "POST", body: form });
  },
  saveActivityManual: (payload: unknown) =>
    api<any>("/api/sync/manual", { method: "POST", body: JSON.stringify(payload) }),
  completeWorkout: (id: number, completed: boolean) =>
    api("/api/workouts/complete", { method: "POST", body: JSON.stringify({ id, completed }) }),
  checkWorkout: (payload: { week_start: string; day_index: number; item_id: string; done: boolean; date?: string }) =>
    api<{ ok: boolean; checks: any[] }>("/api/workouts/check", { method: "POST", body: JSON.stringify(payload) }),
  medicalMarkers: () => api<{ markers: any[] }>("/api/medical/markers"),
  saveMedicalMarkers: (markers: unknown[]) =>
    api<{ markers: any[] }>("/api/medical/markers", { method: "POST", body: JSON.stringify({ markers, confirmed: true }) }),
  deleteMedicalMarker: (id: number) => api<{ markers: any[] }>(`/api/medical/markers?id=${id}`, { method: "DELETE" }),
  parseMedicalLab: (file: Blob, filename = "lab.jpg") => {
    const form = new FormData();
    form.set("image", file, filename);
    return api<any>("/api/medical/parse", { method: "POST", body: form });
  },
  deleteDataRange: (from: string, to: string) =>
    api<any>(`/api/data/range?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { method: "DELETE" }),
};
