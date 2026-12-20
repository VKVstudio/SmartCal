import { json, withUser } from "../lib/handler";
import { getSummary, userToday } from "../lib/store";
import { requireDate } from "../lib/validate";

export const onRequestGet = withUser(async ({ request, env, user }) => {
  const url = new URL(request.url);
  const fallbackTz = env.APP_TIMEZONE || "Asia/Yerevan";
  const today = await userToday(env.DB, user.id, fallbackTz);
  const date = requireDate(url.searchParams.get("date"), today);
  return json(await getSummary(env.DB, user.id, date, fallbackTz));
});
