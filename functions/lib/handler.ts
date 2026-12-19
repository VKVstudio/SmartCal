import { requireUser } from "./auth";
import type { Env } from "./env";
import { error, HttpError, json } from "./http";
import type { UserPublic } from "../../shared/types";

type Handler = (ctx: {
  request: Request;
  env: Env;
  params: Record<string, string>;
  user: UserPublic;
}) => Promise<Response>;

export function withUser(handler: Handler): PagesFunction<Env> {
  return async (context) => {
    try {
      const user = await requireUser(context.request, context.env);
      return await handler({
        request: context.request,
        env: context.env,
        params: context.params as Record<string, string>,
        user,
      });
    } catch (err) {
      return toErrorResponse(err);
    }
  };
}

export function withPublic(
  handler: (ctx: { request: Request; env: Env; params: Record<string, string> }) => Promise<Response>,
): PagesFunction<Env> {
  return async (context) => {
    try {
      return await handler({
        request: context.request,
        env: context.env,
        params: context.params as Record<string, string>,
      });
    } catch (err) {
      return toErrorResponse(err);
    }
  };
}

export function toErrorResponse(err: unknown): Response {
  if (err instanceof HttpError) return error(err.message, err.status);
  const message = err instanceof Error ? err.message : "unknown";
  if (message === "SESSION_SECRET is not configured") {
    return error("Сервер не настроен: нет SESSION_SECRET", 500);
  }
  console.error("api_error", message);
  return error("Что-то пошло не так. Попробуйте ещё раз.", 500);
}

export { json };
