import { json, withUser } from "../lib/handler";
import { readJson } from "../lib/http";
import { getWater, setWater, userToday } from "../lib/store";
import { requireDate } from "../lib/validate";

export const onRequestGet = withUser(async ({ request, env, user }) => {
  const url = new URL(request.url);
  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  const date = requireDate(url.searchParams.get("date"), today);
  return json({ date, ml: await getWater(env.DB, user.id, date) });
});

export const onRequestPost = withUser(async ({ request, env, user }) => {
  const body = await readJson<{ date?: string; ml?: number; add_ml?: number }>(request);
  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  const date = requireDate(body.date, today);
  const current = await getWater(env.DB, user.id, date);
  const next = body.add_ml != null ? current + Number(body.add_ml || 0) : Number(body.ml ?? current);
  const saved = await setWater(env.DB, user.id, date, Number.isFinite(next) ? next : current);
  return json({ date, ml: saved });
});
