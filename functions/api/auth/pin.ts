import { changePin } from "../../lib/auth";
import { json, withUser } from "../../lib/handler";
import { HttpError, readJson } from "../../lib/http";
import { hashPin } from "../../../shared/crypto";

export const onRequestPost = withUser(async ({ request, env, user }) => {
  const body = await readJson<{ current_pin?: string; next_pin?: string }>(request);
  const current = (body.current_pin || "").trim();
  const next = (body.next_pin || "").trim();
  if (!current || !next) throw new HttpError("Укажите текущий и новый PIN", 400);
  await changePin(env.DB, user.id, current, next, await hashPin(next));
  return json({ ok: true });
});
