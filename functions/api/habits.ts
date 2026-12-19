import { json, withUser } from "../lib/handler";
import { refreshHabits, userToday } from "../lib/store";
import { requireDate } from "../lib/validate";

export const onRequestGet = withUser(async ({ request, env, user }) => {
  const url = new URL(request.url);
  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  const date = requireDate(url.searchParams.get("date"), today);
  return json(await refreshHabits(env.DB, user.id, date));
});
