import { isDemoAi } from "../../lib/env";
import { json, withUser } from "../../lib/handler";
import { getHealthProfile, getSettings, userToday } from "../../lib/store";

export const onRequestGet = withUser(async ({ env, user }) => {
  const settings = await getSettings(env.DB, user.id);
  const profile = await getHealthProfile(env.DB, user.id);
  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  return json({
    user,
    settings,
    health_profile: profile,
    today,
    demo_ai: isDemoAi(env),
  });
});
