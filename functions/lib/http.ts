export function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...headers,
    },
  });
}

export function error(message: string, status = 400, extra: Record<string, unknown> = {}): Response {
  return json({ error: message, ...extra }, status);
}

export const DEFAULT_MAX_JSON_BYTES = 2 * 1024 * 1024;
const encoder = new TextEncoder();

export async function readJson<T>(request: Request, maxBytes = DEFAULT_MAX_JSON_BYTES): Promise<T> {
  const clHeader = request.headers.get("content-length");
  if (clHeader) {
    const cl = Number(clHeader);
    if (Number.isFinite(cl) && cl > maxBytes) {
      throw new HttpError(`Размер запроса превышает допустимый лимит (${Math.round(maxBytes / (1024 * 1024))} МБ).`, 413);
    }
  }
  let raw: string;
  try {
    raw = await request.text();
  } catch {
    throw new HttpError("Некорректный JSON", 400);
  }
  if (encoder.encode(raw).byteLength > maxBytes) {
    throw new HttpError(`Размер запроса превышает допустимый лимит (${Math.round(maxBytes / (1024 * 1024))} МБ).`, 413);
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new HttpError("Некорректный JSON", 400);
  }
}

export class HttpError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function isSecureRequest(request: Request): boolean {
  const url = new URL(request.url);
  return url.protocol === "https:";
}

export function cookieHeader(value: string): HeadersInit {
  return { "set-cookie": value };
}
