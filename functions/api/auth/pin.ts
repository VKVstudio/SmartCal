import { changePin } from "../../lib/auth";
import { json, withUser } from "../../lib/handler";
import { HttpError, readJson } from "../../lib/http";
import { enforceAuthRateLimit } from "../../lib/ratelimit";
import { hashPin } from "../../../shared/crypto";
import { isWithinPasswordLimit, readPassword } from "../../../shared/password";

export const onRequestPost = withUser(async ({ request, env, user }) => {
  await enforceAuthRateLimit(env.DB, user.id, "pin");
  const body = await readJson<{ current_pin?: string; next_pin?: string }>(request);
  const current = readPassword(body.current_pin);
  const next = readPassword(body.next_pin);
  if (!current || !next) throw new HttpError("Укажи текущий и новый пароль", 400);
  if (!isWithinPasswordLimit(current) || !isWithinPasswordLimit(next)) {
    throw new HttpError("Пароль слишком длинный", 400);
  }
  await changePin(env.DB, user.id, current, next, await hashPin(next));
  return json({ ok: true });
});
