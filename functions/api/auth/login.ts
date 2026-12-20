import { getUserByUsername, loginUser } from "../../lib/auth";
import { json, withPublic } from "../../lib/handler";
import { HttpError, readJson } from "../../lib/http";
import { enforceAuthRateLimit } from "../../lib/ratelimit";
import { isWithinPasswordLimit, PASSWORD_MAX_LENGTH, readPassword } from "../../../shared/password";

export const onRequestPost = withPublic(async ({ request, env }) => {
  const body = await readJson<{ username?: string; pin?: string }>(request);
  const username = (body.username || "").trim().toLowerCase();
  const pin = readPassword(body.pin);
  if (!username || !pin) throw new HttpError("Укажи аккаунт и пароль", 400);
  if (!isWithinPasswordLimit(pin)) {
    throw new HttpError(`Пароль: до ${PASSWORD_MAX_LENGTH} символов`, 400);
  }
  const existing = await getUserByUsername(env.DB, username);
  if (existing) {
    await enforceAuthRateLimit(env.DB, existing.id, "login");
  }
  const result = await loginUser(env, request, username, pin);
  return json({ user: result.user }, 200, { "set-cookie": result.cookie });
});
