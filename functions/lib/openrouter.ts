import { extractJsonObject } from "../../shared/recognition";
import { isDemoAi, modelChain, type Env } from "./env";

interface ChatMessage {
  role: "system" | "user";
  content: unknown;
}

export async function completeJson(
  env: Env,
  messages: ChatMessage[],
): Promise<{ json: unknown; model: string; demo: boolean }> {
  if (isDemoAi(env)) {
    throw new Error("demo_mode");
  }
  const base = (env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/$/, "");
  let lastError = "model_failed";
  for (const model of modelChain(env)) {
    try {
      const response = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
          "content-type": "application/json",
          "HTTP-Referer": env.APP_BASE_URL || "https://smartcal.vkvstudio.com",
          "X-Title": "SmartCal",
        },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          response_format: { type: "json_object" },
          messages,
        }),
      });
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
): Promise<{ text: string; model: string; demo: boolean }> {
  if (isDemoAi(env)) {
    throw new Error("demo_mode");
  }
  const base = (env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/$/, "");
  let lastError = "model_failed";
  for (const model of modelChain(env)) {
    try {
      const response = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
          "content-type": "application/json",
          "HTTP-Referer": env.APP_BASE_URL || "https://smartcal.vkvstudio.com",
          "X-Title": "SmartCal",
        },
        body: JSON.stringify({
          model,
          temperature: 0.5,
          messages,
        }),
      });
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
