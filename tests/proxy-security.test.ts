import { describe, expect, it } from "vitest";
import {
  isDemoAi,
  llmApiKey,
  llmChatCompletionsUrl,
  modelChainFor,
  type Env,
} from "../functions/lib/env";
import { readJson } from "../functions/lib/http";
import { buildSterileLlmHeaders } from "../functions/lib/openrouter";
import {
  DEFAULT_MAX_BODY_BYTES,
  isAllowedOrigin,
  strictCorsHeaders,
  validateContentLength,
  validateOptionalAccessCode,
  validateOriginAndReferer,
} from "../functions/lib/security";

const mockDb = {} as D1Database;

describe("OpenRouter proxy security hardening", () => {
  it("builds strictly whitelisted sterile outbound headers with zero client/IP/geo headers", () => {
    const env: Env = {
      DB: mockDb,
      LLM_API_KEY: "test-key-123",
      APP_PUBLIC_URL: "https://smartcal.vkvstudio.com/",
      APP_TITLE: "SmartCal",
    };
    const headers = buildSterileLlmHeaders(env);
    expect(Object.keys(headers).sort()).toEqual(["Authorization", "Content-Type", "HTTP-Referer", "X-Title"]);
    expect(headers).toEqual({
      Authorization: "Bearer test-key-123",
      "Content-Type": "application/json",
      "HTTP-Referer": "https://smartcal.vkvstudio.com",
      "X-Title": "SmartCal",
    });
    for (const forbidden of [
      "X-Forwarded-For",
      "X-Real-IP",
      "CF-Connecting-IP",
      "True-Client-IP",
      "CF-IPCountry",
      "User-Agent",
      "Accept-Language",
      "Origin",
      "Referer",
    ]) {
      expect(headers[forbidden]).toBeUndefined();
    }
  });

  it("supports provider-agnostic LLM_BASE_URL, LLM_API_KEY fallback, and LLM_MODEL override", () => {
    expect(llmApiKey({ DB: mockDb, OPENROUTER_API_KEY: "legacy-key" })).toBe("legacy-key");
    expect(llmApiKey({ DB: mockDb, LLM_API_KEY: "new-key", OPENROUTER_API_KEY: "legacy-key" })).toBe("new-key");
    expect(isDemoAi({ DB: mockDb })).toBe(true);
    expect(isDemoAi({ DB: mockDb, LLM_API_KEY: "k" })).toBe(false);

    expect(llmChatCompletionsUrl({ DB: mockDb })).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(llmChatCompletionsUrl({ DB: mockDb, LLM_BASE_URL: "https://relay.example.com/v1/" })).toBe(
      "https://relay.example.com/v1/chat/completions",
    );
    expect(llmChatCompletionsUrl({ DB: mockDb, LLM_BASE_URL: "https://relay.example.com/api/v1/chat/completions" })).toBe(
      "https://relay.example.com/api/v1/chat/completions",
    );
    expect(llmChatCompletionsUrl({ DB: mockDb, LLM_BASE_URL: "http://evil.example.com/v1" })).toBe(
      "https://openrouter.ai/api/v1/chat/completions",
    );

    const chain = modelChainFor({ DB: mockDb, LLM_MODEL: "custom/proxy-model", VISION_MODEL: "qwen/qwen4-35b-a3b" }, "vision");
    expect(chain[0]).toBe("custom/proxy-model");
  });

  it("enforces strict CORS and Origin/Referer allowlist without wildcard *", () => {
    const env: Env = { DB: mockDb, APP_PUBLIC_URL: "https://smartcal.vkvstudio.com" };

    expect(isAllowedOrigin("https://smartcal.vkvstudio.com", "https://smartcal.vkvstudio.com/api/health", env)).toBe(true);
    expect(isAllowedOrigin("https://evil.example", "https://smartcal.vkvstudio.com/api/health", env)).toBe(false);
    expect(isAllowedOrigin("http://127.0.0.1:8788", "http://127.0.0.1:8788/api/health", env)).toBe(true);
    expect(isAllowedOrigin("http://127.0.0.1:8788", "https://smartcal.vkvstudio.com/api/health", env)).toBe(false);

    const allowedCors = strictCorsHeaders("https://smartcal.vkvstudio.com", "https://smartcal.vkvstudio.com/api/health", env);
    expect(allowedCors["Access-Control-Allow-Origin"]).toBe("https://smartcal.vkvstudio.com");
    expect(allowedCors["Access-Control-Allow-Origin"]).not.toBe("*");

    const blockedCors = strictCorsHeaders("https://evil.example", "https://smartcal.vkvstudio.com/api/health", env);
    expect(blockedCors["Access-Control-Allow-Origin"]).toBeUndefined();

    const evilOriginReq = new Request("https://smartcal.vkvstudio.com/api/analyze/text", {
      method: "POST",
      headers: { Origin: "https://evil.example" },
    });
    expect(() => validateOriginAndReferer(evilOriginReq, env)).toThrow(/запрещён/i);

    const evilRefererReq = new Request("https://smartcal.vkvstudio.com/api/analyze/text", {
      method: "POST",
      headers: { Referer: "https://evil.example/page" },
    });
    expect(() => validateOriginAndReferer(evilRefererReq, env)).toThrow(/запрещён/i);

    const okReq = new Request("https://smartcal.vkvstudio.com/api/analyze/text", {
      method: "POST",
      headers: { Origin: "https://smartcal.vkvstudio.com" },
    });
    expect(() => validateOriginAndReferer(okReq, env)).not.toThrow();
  });

  it("enforces 413 body size limits and optional APP_ACCESS_CODE", async () => {
    const oversized = new Request("https://smartcal.vkvstudio.com/api/analyze/text", {
      method: "POST",
      headers: { "Content-Length": String(DEFAULT_MAX_BODY_BYTES + 10) },
    });
    expect(() => validateContentLength(oversized, DEFAULT_MAX_BODY_BYTES)).toThrow(/лимит/i);

    const hugeJsonReq = new Request("https://smartcal.vkvstudio.com/api/analyze/text", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "a".repeat(200) }),
    });
    await expect(readJson(hugeJsonReq, 64)).rejects.toMatchObject({ status: 413 });

    const envNoCode: Env = { DB: mockDb };
    expect(() =>
      validateOptionalAccessCode(new Request("https://smartcal.vkvstudio.com/api/analyze/text"), envNoCode, "/api/analyze/text"),
    ).not.toThrow();

    const envWithCode: Env = { DB: mockDb, APP_ACCESS_CODE: "secret-42" };
    expect(() =>
      validateOptionalAccessCode(new Request("https://smartcal.vkvstudio.com/api/analyze/text"), envWithCode, "/api/analyze/text"),
    ).toThrow(/код доступа/i);
    expect(() =>
      validateOptionalAccessCode(
        new Request("https://smartcal.vkvstudio.com/api/analyze/text", { headers: { "X-App-Access-Code": "secret-42" } }),
        envWithCode,
        "/api/analyze/text",
      ),
    ).not.toThrow();
    expect(() =>
      validateOptionalAccessCode(new Request("https://smartcal.vkvstudio.com/api/health"), envWithCode, "/api/health"),
    ).not.toThrow();
  });
});
