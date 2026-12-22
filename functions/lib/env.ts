export type AiTask = "vision" | "text" | "recalc";

export interface Env {
  DB: D1Database;
  LLM_API_KEY?: string;
  LLM_BASE_URL?: string;
  LLM_MODEL?: string;
  OPENROUTER_API_KEY?: string;
  OPENROUTER_BASE_URL?: string;
  SESSION_SECRET?: string;
  VISION_MODEL?: string;
  TEXT_MODEL?: string;
  FAST_RECALC_MODEL?: string;
  FALLBACK_MODEL?: string;
  FALLBACK_MODEL_2?: string;
  OPENROUTER_MODEL?: string;
  OPENROUTER_FALLBACK_MODEL?: string;
  OPENROUTER_FALLBACK_MODEL_2?: string;
  AI_DAILY_LIMIT_PER_USER?: string;
  AI_MINUTE_LIMIT_PER_USER?: string;
  APP_TIMEZONE?: string;
  APP_BASE_URL?: string;
  APP_PUBLIC_URL?: string;
  APP_TITLE?: string;
  APP_ACCESS_CODE?: string;
  GOOGLE_TTS_API_KEY?: string;
  GOOGLE_TTS_SERVICE_ACCOUNT_JSON?: string;
}

const DEFAULT_CHAT_COMPLETIONS_URL = "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_APP_PUBLIC_URL = "https://smartcal.vkvstudio.com";
const DEFAULT_APP_TITLE = "SmartCal";

export function sessionSecret(env: Env): string {
  const secret = env.SESSION_SECRET?.trim();
  if (!secret) {
    throw new Error("SESSION_SECRET is not configured");
  }
  return secret;
}

export function llmApiKey(env: Env): string {
  return (env.LLM_API_KEY || env.OPENROUTER_API_KEY || "").trim();
}

export function isDemoAi(env: Env): boolean {
  return !llmApiKey(env);
}

function isAllowedLlmEndpointUrl(raw: string): boolean {
  return /^https:\/\//i.test(raw) || /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?(?:\/|$)/i.test(raw);
}

export function llmChatCompletionsUrl(env: Env): string {
  const raw = (env.LLM_BASE_URL || env.OPENROUTER_BASE_URL || DEFAULT_CHAT_COMPLETIONS_URL).trim().replace(/\/+$/, "");
  if (!raw || !isAllowedLlmEndpointUrl(raw)) {
    return DEFAULT_CHAT_COMPLETIONS_URL;
  }
  if (/\/chat\/completions$/i.test(raw)) {
    return raw;
  }
  return `${raw}/chat/completions`;
}

export function openRouterBaseUrl(env: Env): string {
  return llmChatCompletionsUrl(env).replace(/\/chat\/completions$/i, "");
}

export function appPublicUrl(env: Env): string {
  const raw = (env.APP_PUBLIC_URL || env.APP_BASE_URL || DEFAULT_APP_PUBLIC_URL).trim().replace(/\/+$/, "");
  return /^https?:\/\//i.test(raw) ? raw : DEFAULT_APP_PUBLIC_URL;
}

export function appTitle(env: Env): string {
  return (env.APP_TITLE || DEFAULT_APP_TITLE).trim() || DEFAULT_APP_TITLE;
}

export function modelChainFor(env: Env, task: AiTask): string[] {
  const overridePrimary = env.LLM_MODEL?.trim();
  const legacyPrimary = env.OPENROUTER_MODEL?.trim();
  const fallback1 = (env.FALLBACK_MODEL || env.OPENROUTER_FALLBACK_MODEL || "qwen/qwen3.8-flash").trim();
  const fallback2 = (env.FALLBACK_MODEL_2 || env.OPENROUTER_FALLBACK_MODEL_2 || "google/gemini-2.5-flash-lite").trim();

  let primary = overridePrimary || legacyPrimary || "qwen/qwen4-35b-a3b";
  if (!overridePrimary) {
    if (task === "vision") primary = (env.VISION_MODEL || legacyPrimary || "qwen/qwen4-35b-a3b").trim();
    else if (task === "text") primary = (env.TEXT_MODEL || legacyPrimary || "qwen/qwen4-35b-a3b").trim();
    else if (task === "recalc") primary = (env.FAST_RECALC_MODEL || fallback1 || "qwen/qwen3.8-flash").trim();
  }

  return [primary, fallback1, fallback2].filter((model, index, all) => model && all.indexOf(model) === index);
}

export function modelChain(env: Env): string[] {
  return modelChainFor(env, "vision");
}

export function aiLimits(env: Env): { daily: number; perMinute: number } {
  const daily = Math.max(5, Math.min(500, Number(env.AI_DAILY_LIMIT_PER_USER) || 60));
  const perMinute = Math.max(2, Math.min(60, Number(env.AI_MINUTE_LIMIT_PER_USER) || 12));
  return { daily, perMinute };
}
