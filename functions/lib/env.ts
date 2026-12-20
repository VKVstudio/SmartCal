export type AiTask = "vision" | "text" | "recalc";

export interface Env {
  DB: D1Database;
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
}

export function sessionSecret(env: Env): string {
  const secret = env.SESSION_SECRET?.trim();
  if (!secret) {
    throw new Error("SESSION_SECRET is not configured");
  }
  return secret;
}

export function isDemoAi(env: Env): boolean {
  return !env.OPENROUTER_API_KEY?.trim();
}

export function openRouterBaseUrl(env: Env): string {
  const raw = (env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1").trim().replace(/\/$/, "");
  if (/^https:\/\//i.test(raw) || /^http:\/\/127\.0\.0\.1(?::\d+)?\b/i.test(raw)) {
    return raw;
  }
  return "https://openrouter.ai/api/v1";
}

export function modelChainFor(env: Env, task: AiTask): string[] {
  const legacyPrimary = env.OPENROUTER_MODEL?.trim();
  const fallback1 = (env.FALLBACK_MODEL || env.OPENROUTER_FALLBACK_MODEL || "qwen/qwen3.8-flash").trim();
  const fallback2 = (env.FALLBACK_MODEL_2 || env.OPENROUTER_FALLBACK_MODEL_2 || "google/gemini-2.5-flash").trim();

  let primary = legacyPrimary || "qwen/qwen4-35b-a3b";
  if (task === "vision") primary = (env.VISION_MODEL || legacyPrimary || "qwen/qwen4-35b-a3b").trim();
  else if (task === "text") primary = (env.TEXT_MODEL || legacyPrimary || "qwen/qwen4-35b-a3b").trim();
  else if (task === "recalc") primary = (env.FAST_RECALC_MODEL || fallback1 || "qwen/qwen3.8-flash").trim();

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
