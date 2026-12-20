import { json, withUser } from "../../lib/handler";
import { deleteMeal, getSummary, userToday } from "../../lib/store";
import { asPositiveId, requireDate } from "../../lib/validate";

export const onRequestDelete = withUser(async ({ env, user, params, request }) => {
  const id = asPositiveId(params.id);
  await deleteMeal(env.DB, user.id, id);
  const url = new URL(request.url);
  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  const date = requireDate(url.searchParams.get("date"), today);
  return json({ ok: true, summary: await getSummary(env.DB, user.id, date) });
});
