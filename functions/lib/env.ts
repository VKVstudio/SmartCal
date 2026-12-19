export interface Env {
  DB: D1Database;
  OPENROUTER_API_KEY?: string;
  SESSION_SECRET?: string;
  OPENROUTER_MODEL?: string;
  OPENROUTER_FALLBACK_MODEL?: string;
  OPENROUTER_FALLBACK_MODEL_2?: string;
  OPENROUTER_BASE_URL?: string;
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

export function modelChain(env: Env): string[] {
  return [
    env.OPENROUTER_MODEL || "qwen/qwen4-35b-a3b",
    env.OPENROUTER_FALLBACK_MODEL || "qwen/qwen3.8-flash",
    env.OPENROUTER_FALLBACK_MODEL_2 || "google/gemini-2.5-flash",
  ].filter((model, index, all) => model && all.indexOf(model) === index);
}
