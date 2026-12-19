import { isDemoAi } from "../../lib/env";
import { json, withUser } from "../../lib/handler";
import { getSettings } from "../../lib/store";

export const onRequestGet = withUser(async ({ env, user }) => {
  const settings = await getSettings(env.DB, user.id);
  return json({ user, settings, demo_ai: isDemoAi(env) });
});
