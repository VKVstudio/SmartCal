import type { Env } from "../lib/env";
import { toErrorResponse } from "../lib/handler";
import {
  isAllowedOrigin,
  maxBodyBytesForPath,
  strictCorsHeaders,
  validateContentLength,
  validateOptionalAccessCode,
  validateOriginAndReferer,
} from "../lib/security";

export const onRequest: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const origin = request.headers.get("origin");
  const cors = strictCorsHeaders(origin, request.url, env);
  const url = new URL(request.url);

  if (request.method === "OPTIONS") {
    if (origin && !isAllowedOrigin(origin, request.url, env)) {
      return new Response(JSON.stringify({ error: "Запрос с этого домена запрещён" }), {
        status: 403,
        headers: { "content-type": "application/json; charset=utf-8", Vary: "Origin" },
      });
    }
    return new Response(null, { status: 204, headers: cors });
  }

  try {
    // Token-authenticated activity sync webhook skips Origin/Referer check;
    // it strictly validates Authorization: Bearer <token> inside its handler.
    if (url.pathname !== "/api/sync/activity") {
      validateOriginAndReferer(request, env);
    }
    validateContentLength(request, maxBodyBytesForPath(url.pathname));
    if (url.pathname !== "/api/sync/activity") {
      validateOptionalAccessCode(request, env, url.pathname);
    }
  } catch (err) {
    const res = toErrorResponse(err);
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries(cors)) headers.set(k, v);
    return new Response(res.body, { status: res.status, headers });
  }

  const response = await context.next();
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(cors)) headers.set(k, v);
  return new Response(response.body, { status: response.status, headers });
};
