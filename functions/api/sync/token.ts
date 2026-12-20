import { json, withUser } from "../../lib/handler";

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function randomTokenHex(byteLen = 24): string {
  const buf = new Uint8Array(byteLen);
  crypto.getRandomValues(buf);
  return Array.from(buf)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export const onRequestGet = withUser(async ({ env, user }) => {
  const row = await env.DB.prepare("SELECT created_at FROM sync_tokens WHERE user_id = ?")
    .bind(user.id)
    .first<{ created_at: string }>()
    .catch(() => null);
  return json({ has_token: Boolean(row), created_at: row?.created_at ?? null });
});

export const onRequestPost = withUser(async ({ env, user }) => {
  const token = `sc_${randomTokenHex(24)}`;
  const hash = await sha256Hex(token);
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO sync_tokens (user_id, token_hash, created_at)
     VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET token_hash = excluded.token_hash, created_at = excluded.created_at`,
  )
    .bind(user.id, hash, now)
    .run();
  return json({ token, created_at: now });
});
