import { isIsoDate } from "../../../shared/nutrition";
import { json, withUser } from "../../lib/handler";
import { userToday } from "../../lib/store";
import { readJson } from "../../lib/http";
import { upsertActivityMetrics, type ActivityPayload } from "./activity";

export const onRequestPost = withUser(async ({ request, env, user }) => {
  const body = await readJson<ActivityPayload>(request);
  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  const date = body.date && isIsoDate(body.date) ? body.date : today;
  const saved = await upsertActivityMetrics(env.DB, user.id, date, body, body.source || "screenshot");
  return json({ ok: true, date, metrics: saved });
});
