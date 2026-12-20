import { json, withUser } from "../../lib/handler";
import { HttpError } from "../../lib/http";
import { deleteDataInRange, userToday } from "../../lib/store";
import { requireDate } from "../../lib/validate";

export const onRequestDelete = withUser(async ({ request, env, user }) => {
  const url = new URL(request.url);
  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  const from = requireDate(url.searchParams.get("from"), today);
  const to = requireDate(url.searchParams.get("to"), from);
  if (from > to) throw new HttpError("Начальная дата позже конечной", 400);
  const diffDays = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  if (diffDays > 366) throw new HttpError("Можно удалить не больше года за один раз", 400);
  const result = await deleteDataInRange(env.DB, user.id, from, to);
  return json({ ok: true, from, to, ...result });
});
