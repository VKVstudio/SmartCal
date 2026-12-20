import { json, withUser } from "../../lib/handler";
import { readJson } from "../../lib/http";
import { sanitizeText } from "../../lib/validate";

export const onRequestPost = withUser(async ({ request, env, user }) => {
  const body = await readJson<{ endpoint?: string }>(request).catch((): { endpoint?: string } => ({}));
  const endpoint = sanitizeText(body.endpoint, 600);
  if (endpoint) {
    await env.DB.prepare("DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?")
      .bind(user.id, endpoint)
      .run();
  } else {
    await env.DB.prepare("DELETE FROM push_subscriptions WHERE user_id = ?").bind(user.id).run();
  }
  await env.DB.prepare("UPDATE settings SET push_enabled = 0 WHERE user_id = ?").bind(user.id).run();
  return json({ ok: true, push_enabled: false });
});
