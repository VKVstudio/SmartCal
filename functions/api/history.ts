import { addDaysIso } from "../../shared/nutrition";
import { json, withUser } from "../lib/handler";
import { historyRange, userToday } from "../lib/store";
import { requireDate } from "../lib/validate";

export const onRequestGet = withUser(async ({ request, env, user }) => {
  const url = new URL(request.url);
  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  const days = Math.min(90, Math.max(7, Number(url.searchParams.get("days") || 7)));
  const to = requireDate(url.searchParams.get("to"), today);
  let from = requireDate(url.searchParams.get("from"), addDaysIso(to, -(days - 1)));
  const minAllowed = addDaysIso(to, -89);
  if (from < minAllowed) from = minAllowed;
  if (from > to) from = to;
  return json({
    from,
    to,
    today,
    profile_weight_kg: user.weight_kg,
    days: await historyRange(env.DB, user.id, from, to, today),
  });
});
