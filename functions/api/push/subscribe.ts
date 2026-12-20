import { json, withUser } from "../../lib/handler";
import { HttpError, readJson } from "../../lib/http";
import { sanitizeText } from "../../lib/validate";

export const onRequestPost = withUser(async ({ request, env, user }) => {
  const body = await readJson<{
    endpoint?: string;
    keys?: { p256dh?: string; auth?: string };
    quiet_from?: string;
    quiet_to?: string;
  }>(request);

  const endpoint = sanitizeText(body.endpoint, 600);
  const p256dh = sanitizeText(body.keys?.p256dh, 200);
  const auth = sanitizeText(body.keys?.auth, 120);
  if (!endpoint.startsWith("https://") || !p256dh || !auth) {
    throw new HttpError("Некорректные параметры подписки на уведомления", 400);
  }

  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET
       user_id = excluded.user_id,
       p256dh = excluded.p256dh,
       auth = excluded.auth`,
  )
    .bind(user.id, endpoint, p256dh, auth, now)
    .run();

  const quietFrom = typeof body.quiet_from === "string" && /^\d{2}:\d{2}$/.test(body.quiet_from) ? body.quiet_from : "22:00";
  const quietTo = typeof body.quiet_to === "string" && /^\d{2}:\d{2}$/.test(body.quiet_to) ? body.quiet_to : "09:00";
  await env.DB.prepare("UPDATE settings SET push_enabled = 1, quiet_from = ?, quiet_to = ? WHERE user_id = ?")
    .bind(quietFrom, quietTo, user.id)
    .run();

  return json({ ok: true, push_enabled: true, quiet_from: quietFrom, quiet_to: quietTo });
});
