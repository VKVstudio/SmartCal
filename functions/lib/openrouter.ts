import { extractJsonObject } from "../../shared/recognition";
import { isDemoAi, modelChainFor, openRouterBaseUrl, type AiTask, type Env } from "./env";

interface ChatMessage {
  role: "system" | "user";
  content: unknown;
}

interface CompletionOptions {
  task?: AiTask;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  totalBudgetMs?: number;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function completeJson(
  env: Env,
  messages: ChatMessage[],
  options: CompletionOptions = {},
): Promise<{ json: unknown; model: string; demo: boolean }> {
  if (isDemoAi(env)) {
    throw new Error("demo_mode");
  }
  const base = openRouterBaseUrl(env);
  const task = options.task ?? "vision";
  const perAttemptCap = options.timeoutMs ?? (task === "recalc" ? 16_000 : 22_000);
  const deadline = Date.now() + (options.totalBudgetMs ?? 55_000);
  let lastError = "model_failed";

  for (const model of modelChainFor(env, task)) {
    const remaining = deadline - Date.now();
    if (remaining < 3_000) break;
    try {
      const response = await fetchWithTimeout(
        `${base}/chat/completions`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
            "content-type": "application/json",
            "HTTP-Referer": env.APP_BASE_URL || "https://smartcal.vkvstudio.com",
            "X-Title": "SmartCal",
          },
          body: JSON.stringify({
            model,
            temperature: options.temperature ?? 0.15,
            max_tokens: options.maxTokens ?? 1800,
            response_format: { type: "json_object" },
            messages,
          }),
        },
        Math.min(perAttemptCap, remaining),
      );
      if (!response.ok) {
        lastError = `openrouter_${response.status}`;
        continue;
      }
      const payload = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = payload.choices?.[0]?.message?.content;
      if (!content) {
        lastError = "empty_model_response";
        continue;
      }
      return { json: extractJsonObject(content), model, demo: false };
    } catch (err) {
      lastError = err instanceof Error ? err.message : "model_failed";
    }
  }
  throw new Error(lastError);
}

export async function completeText(
  env: Env,
  messages: ChatMessage[],
  options: CompletionOptions = {},
): Promise<{ text: string; model: string; demo: boolean }> {
  if (isDemoAi(env)) {
    throw new Error("demo_mode");
  }
  const base = openRouterBaseUrl(env);
  const task = options.task ?? "text";
  const perAttemptCap = options.timeoutMs ?? 20_000;
  const deadline = Date.now() + (options.totalBudgetMs ?? 45_000);
  let lastError = "model_failed";

  for (const model of modelChainFor(env, task)) {
    const remaining = deadline - Date.now();
    if (remaining < 3_000) break;
    try {
      const response = await fetchWithTimeout(
        `${base}/chat/completions`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
            "content-type": "application/json",
            "HTTP-Referer": env.APP_BASE_URL || "https://smartcal.vkvstudio.com",
            "X-Title": "SmartCal",
          },
          body: JSON.stringify({
            model,
            temperature: options.temperature ?? 0.45,
            max_tokens: options.maxTokens ?? 420,
            messages,
          }),
        },
        Math.min(perAttemptCap, remaining),
      );
      if (!response.ok) {
        lastError = `openrouter_${response.status}`;
        continue;
      }
      const payload = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = payload.choices?.[0]?.message?.content?.trim();
      if (!content) {
        lastError = "empty_model_response";
        continue;
      }
      return { text: content.replace(/^["«]|["»]$/g, ""), model, demo: false };
    } catch (err) {
      lastError = err instanceof Error ? err.message : "model_failed";
    }
  }
  throw new Error(lastError);
}
