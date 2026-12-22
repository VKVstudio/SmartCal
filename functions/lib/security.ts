import { appPublicUrl, type Env } from "./env";
import { HttpError } from "./http";

export const DEFAULT_MAX_BODY_BYTES = 2 * 1024 * 1024;
export const MEDICAL_PARSE_MAX_BODY_BYTES = 4 * 1024 * 1024;

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const AI_PROTECTED_PREFIXES = ["/api/analyze/", "/api/coach/", "/api/medical/parse"];

export function maxBodyBytesForPath(pathname: string): number {
  if (pathname === "/api/medical/parse" || pathname === "/api/analyze/photo") {
    return MEDICAL_PARSE_MAX_BODY_BYTES;
  }
  return DEFAULT_MAX_BODY_BYTES;
}

export function isLocalOrigin(origin: string): boolean {
  return /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(origin.trim());
}

function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

export function isAllowedOrigin(origin: string, requestUrl: string, env: Env): boolean {
  const cleanOrigin = origin.trim();
  if (!cleanOrigin) return false;
  const configuredOrigin = originOf(appPublicUrl(env));
  if (configuredOrigin && cleanOrigin === configuredOrigin) return true;
  const reqOrigin = originOf(requestUrl);
  if (reqOrigin && isLocalOrigin(reqOrigin) && isLocalOrigin(cleanOrigin)) return true;
  return false;
}

export function strictCorsHeaders(origin: string | null, requestUrl: string, env: Env): Record<string, string> {
  if (origin && isAllowedOrigin(origin, requestUrl, env)) {
    return {
      "Access-Control-Allow-Origin": origin,
      Vary: "Origin",
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-App-Access-Code",
    };
  }
  return { Vary: "Origin" };
}

export function validateOriginAndReferer(request: Request, env: Env): void {
  const origin = request.headers.get("origin");
  if (origin) {
    if (!isAllowedOrigin(origin, request.url, env)) {
      throw new HttpError("Запрос с этого домена запрещён", 403);
    }
    return;
  }
  if (MUTATING_METHODS.has(request.method.toUpperCase())) {
    const referer = request.headers.get("referer");
    if (referer) {
      const refOrigin = originOf(referer);
      if (!refOrigin || !isAllowedOrigin(refOrigin, request.url, env)) {
        throw new HttpError("Запрос с этого источника запрещён", 403);
      }
    }
  }
}

export function validateContentLength(request: Request, maxBytes: number): void {
  const raw = request.headers.get("content-length");
  if (!raw) return;
  const len = Number(raw);
  if (Number.isFinite(len) && len > maxBytes) {
    const mb = Math.round(maxBytes / (1024 * 1024));
    throw new HttpError(`Размер запроса превышает допустимый лимит (${mb} МБ).`, 413);
  }
}

function constantTimeEqual(a: string, b: string): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

export function validateOptionalAccessCode(request: Request, env: Env, pathname: string): void {
  const expected = env.APP_ACCESS_CODE?.trim();
  if (!expected) return;
  const needsCode = AI_PROTECTED_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  if (!needsCode) return;
  const provided = (request.headers.get("x-app-access-code") || "").trim();
  if (!constantTimeEqual(provided, expected)) {
    throw new HttpError("Требуется код доступа приложения", 403);
  }
}
