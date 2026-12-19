import { json, withPublic } from "../../lib/handler";

export const onRequestGet = withPublic(async ({ env }) => {
  const rows = await env.DB.prepare(
    "SELECT username, display_name, onboarding_complete FROM users ORDER BY id ASC",
  ).all<{ username: string; display_name: string; onboarding_complete: number }>();
  return json({
    accounts: (rows.results ?? []).map((row) => ({
      username: row.username,
      display_name: row.display_name,
      onboarding_complete: Boolean(row.onboarding_complete),
    })),
  });
});
