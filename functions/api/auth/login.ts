import { loginUser } from "../../lib/auth";
import { json, withPublic } from "../../lib/handler";
import { HttpError, readJson } from "../../lib/http";

export const onRequestPost = withPublic(async ({ request, env }) => {
  const body = await readJson<{ username?: string; pin?: string }>(request);
  const username = (body.username || "").trim().toLowerCase();
  const pin = (body.pin || "").trim();
  if (!username || !pin) throw new HttpError("Укажите аккаунт и PIN", 400);
  const result = await loginUser(env, request, username, pin);
  return json({ user: result.user }, 200, { "set-cookie": result.cookie });
});
