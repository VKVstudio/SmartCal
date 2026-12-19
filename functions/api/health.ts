import { isDemoAi } from "../lib/env";
import { json, withPublic } from "../lib/handler";

export const onRequestGet = withPublic(async ({ env }) => {
  let db = false;
  try {
    await env.DB.prepare("SELECT 1").first();
    db = true;
  } catch {
    db = false;
  }
  return json({
    ok: db,
    service: "smartcal",
    demo_ai: isDemoAi(env),
    time: new Date().toISOString(),
  });
});
