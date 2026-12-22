import { extractJsonObject } from "../../shared/recognition";
import { appPublicUrl, appTitle, isDemoAi, llmApiKey, llmChatCompletionsUrl, modelChainFor, type AiTask, type Env } from "./env";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: unknown;
}

export type ReasoningEffort = "none" | "minimal" | "low" | "medium";

interface CompletionOptions {
  task?: AiTask;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  totalBudgetMs?: number;
  reasoningEffort?: ReasoningEffort;
}

function buildReasoningParam(reasoningEffort: ReasoningEffort): { enabled: false } | { effort: Exclude<ReasoningEffort, "none"> } {
  return reasoningEffort === "none" ? { enabled: false } : { effort: reasoningEffort };
}

function defaultReasoningEffort(task: AiTask, maxTokens: number): ReasoningEffort {
  if (task === "text" && maxTokens > 800) return "low";
  return "none";
}

function defaultTimeouts(task: AiTask): { perAttemptCap: number; totalBudgetMs: number } {
  if (task === "recalc") return { perAttemptCap: 15_000, totalBudgetMs: 32_000 };
  if (task === "text") return { perAttemptCap: 25_000, totalBudgetMs: 46_000 };
  return { perAttemptCap: 16_000, totalBudgetMs: 42_000 };
}

/**
 * Builds a strictly whitelisted, sterile outbound header set from server env only.
 * Never copies or forwards any client request headers (IP, geo, User-Agent, Origin, Referer, Accept-Language).
 */
export function buildSterileLlmHeaders(env: Env): Record<string, string> {
  return {
    Authorization: `Bearer ${llmApiKey(env)}`,
    "Content-Type": "application/json",
    "HTTP-Referer": appPublicUrl(env),
    "X-Title": appTitle(env),
  };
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
  const endpointUrl = llmChatCompletionsUrl(env);
  const headers = buildSterileLlmHeaders(env);
  const task = options.task ?? "vision";
  const maxTokens = options.maxTokens ?? 1800;
  const reasoningEffort = options.reasoningEffort ?? defaultReasoningEffort(task, maxTokens);
  const timeouts = defaultTimeouts(task);
  const perAttemptCap = options.timeoutMs ?? timeouts.perAttemptCap;
  const deadline = Date.now() + (options.totalBudgetMs ?? timeouts.totalBudgetMs);
  let lastError = "model_failed";

  for (const model of modelChainFor(env, task)) {
    const remaining = deadline - Date.now();
    if (remaining < 3_000) break;
    try {
      const retryBody = {
        model,
        temperature: options.temperature ?? 0.15,
        max_tokens: maxTokens,
        messages,
      };
      const baseBody = {
        ...retryBody,
        reasoning: buildReasoningParam(reasoningEffort),
      };
      let response = await fetchWithTimeout(
        endpointUrl,
        {
          method: "POST",
          headers,
          body: JSON.stringify({ ...baseBody, response_format: { type: "json_object" } }),
        },
        Math.min(perAttemptCap, remaining),
      );
      if (response.status === 400) {
        const retryRemaining = deadline - Date.now();
        if (retryRemaining >= 3_000) {
          response = await fetchWithTimeout(
            endpointUrl,
            {
              method: "POST",
              headers,
              body: JSON.stringify(baseBody),
            },
            Math.min(perAttemptCap, retryRemaining),
          );
        }
      }
      if (response.status === 400) {
        const retryRemaining2 = deadline - Date.now();
        if (retryRemaining2 >= 3_000) {
          response = await fetchWithTimeout(
            endpointUrl,
            {
              method: "POST",
              headers,
              body: JSON.stringify(retryBody),
            },
            Math.min(perAttemptCap, retryRemaining2),
          );
        }
      }
      if (!response.ok) {
        lastError = `${model}:http_${response.status}`;
        continue;
      }
      const payload = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = payload.choices?.[0]?.message?.content;
      if (!content) {
        lastError = `${model}:empty_response`;
        continue;
      }
      return { json: extractJsonObject(content), model, demo: false };
    } catch (err) {
      lastError = `${model}:${err instanceof Error ? err.name : "err"}`;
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
  const endpointUrl = llmChatCompletionsUrl(env);
  const headers = buildSterileLlmHeaders(env);
  const task = options.task ?? "text";
  const maxTokens = options.maxTokens ?? 420;
  const reasoningEffort = options.reasoningEffort ?? defaultReasoningEffort(task, maxTokens);
  const timeouts = defaultTimeouts(task);
  const perAttemptCap = options.timeoutMs ?? timeouts.perAttemptCap;
  const deadline = Date.now() + (options.totalBudgetMs ?? timeouts.totalBudgetMs);
  let lastError = "model_failed";

  for (const model of modelChainFor(env, task)) {
    const remaining = deadline - Date.now();
    if (remaining < 3_000) break;
    try {
      const retryBody = {
        model,
        temperature: options.temperature ?? 0.45,
        max_tokens: maxTokens,
        messages,
      };
      const baseBody = {
        ...retryBody,
        reasoning: buildReasoningParam(reasoningEffort),
      };
      let response = await fetchWithTimeout(
        endpointUrl,
        {
          method: "POST",
          headers,
          body: JSON.stringify(baseBody),
        },
        Math.min(perAttemptCap, remaining),
      );
      if (response.status === 400) {
        const retryRemaining = deadline - Date.now();
        if (retryRemaining >= 3_000) {
          response = await fetchWithTimeout(
            endpointUrl,
            {
              method: "POST",
              headers,
              body: JSON.stringify(retryBody),
            },
            Math.min(perAttemptCap, retryRemaining),
          );
        }
      }
      if (!response.ok) {
        lastError = `${model}:http_${response.status}`;
        continue;
      }
      const payload = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = payload.choices?.[0]?.message?.content?.trim();
      if (!content) {
        lastError = `${model}:empty_response`;
        continue;
      }
      return { text: content.replace(/^["«]|["»]$/g, ""), model, demo: false };
    } catch (err) {
      lastError = `${model}:${err instanceof Error ? err.name : "err"}`;
    }
  }
  throw new Error(lastError);
}
