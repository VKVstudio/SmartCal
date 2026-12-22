import { sanitizeRussianText } from "../../../shared/sanitize";
import type { Env } from "../../lib/env";
import { json, withUser } from "../../lib/handler";
import { HttpError, readJson } from "../../lib/http";
import { getSettings } from "../../lib/store";

const MAX_TTS_CHARS = 1200;
const MONTHLY_FREE_CAP_CHARS = 900_000;
const GOOGLE_TTS_ENDPOINT = "https://texttospeech.googleapis.com/v1/text:synthesize";
const GOOGLE_OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
const TTS_SCOPE = "https://www.googleapis.com/auth/cloud-platform";

let cachedAccessToken: { token: string; expiresAtMs: number } | null = null;

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const body = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

async function getServiceAccountAccessToken(saJsonRaw: string): Promise<string> {
  if (cachedAccessToken && Date.now() < cachedAccessToken.expiresAtMs - 60_000) {
    return cachedAccessToken.token;
  }
  const sa = JSON.parse(saJsonRaw) as { client_email?: string; private_key?: string };
  if (!sa.client_email || !sa.private_key) {
    throw new Error("invalid_service_account");
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: sa.client_email,
      scope: TTS_SCOPE,
      aud: GOOGLE_OAUTH_TOKEN_URL,
      iat: nowSec,
      exp: nowSec + 3600,
    }),
  );
  const signingInput = `${header}.${claim}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(sa.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(signingInput)),
  );
  const assertion = `${signingInput}.${base64UrlEncode(sig)}`;
  const tokenRes = await fetch(GOOGLE_OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  if (!tokenRes.ok) {
    throw new Error(`oauth_http_${tokenRes.status}`);
  }
  const tokenData = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
  if (!tokenData.access_token) throw new Error("missing_access_token");
  cachedAccessToken = {
    token: tokenData.access_token,
    expiresAtMs: Date.now() + Math.max(300, Number(tokenData.expires_in) || 3600) * 1000,
  };
  return cachedAccessToken.token;
}

async function reserveMonthlyChars(db: D1Database, userId: number, chars: number): Promise<boolean> {
  const month = new Date().toISOString().slice(0, 7);
  const bucket = `tts:${month}`;
  const nowSec = Math.floor(Date.now() / 1000);
  await db
    .prepare(
      `INSERT INTO rate_limits (user_id, bucket, count, window_start)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, bucket) DO UPDATE SET
         count = rate_limits.count + excluded.count`,
    )
    .bind(userId, bucket, chars, nowSec)
    .run();
  const row = await db
    .prepare("SELECT SUM(count) AS total FROM rate_limits WHERE bucket = ?")
    .bind(bucket)
    .first<{ total: number }>();
  const total = Number(row?.total ?? 0);
  if (total > MONTHLY_FREE_CAP_CHARS) {
    await db
      .prepare("UPDATE rate_limits SET count = MAX(0, count - ?) WHERE user_id = ? AND bucket = ?")
      .bind(chars, userId, bucket)
      .run();
    return false;
  }
  return true;
}

async function refundMonthlyChars(db: D1Database, userId: number, chars: number): Promise<void> {
  const bucket = `tts:${new Date().toISOString().slice(0, 7)}`;
  await db
    .prepare("UPDATE rate_limits SET count = MAX(0, count - ?) WHERE user_id = ? AND bucket = ?")
    .bind(chars, userId, bucket)
    .run()
    .catch(() => {});
}

export function selectGoogleTtsVoices(userSex?: string | null): [string, string] {
  if (userSex === "female") {
    return ["ru-RU-Chirp3-HD-Charon", "ru-RU-Wavenet-B"];
  }
  return ["ru-RU-Chirp3-HD-Aoede", "ru-RU-Wavenet-C"];
}

function cleanTtsText(raw: unknown): string {
  return sanitizeRussianText(String(raw || ""))
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TTS_CHARS);
}

async function synthesizeGoogle(env: Env, text: string, voiceName: string): Promise<Uint8Array | null> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  let url = GOOGLE_TTS_ENDPOINT;
  if (env.GOOGLE_TTS_API_KEY?.trim()) {
    url = `${GOOGLE_TTS_ENDPOINT}?key=${encodeURIComponent(env.GOOGLE_TTS_API_KEY.trim())}`;
  } else if (env.GOOGLE_TTS_SERVICE_ACCOUNT_JSON?.trim()) {
    const accessToken = await getServiceAccountAccessToken(env.GOOGLE_TTS_SERVICE_ACCOUNT_JSON.trim());
    headers.Authorization = `Bearer ${accessToken}`;
  } else {
    return null;
  }

  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify({
      input: { text },
      voice: { languageCode: "ru-RU", name: voiceName },
      audioConfig: { audioEncoding: "MP3", speakingRate: 1.02 },
    }),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { audioContent?: string };
  if (!data.audioContent) return null;
  const bin = atob(data.audioContent);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export const onRequestPost = withUser(async ({ request, env, user }) => {
  const settings = await getSettings(env.DB, user.id);
  if (!settings.module_coach || !settings.advice_voice) {
    return json({ ok: false, fallback: true });
  }

  const hasCreds = Boolean(env.GOOGLE_TTS_API_KEY?.trim() || env.GOOGLE_TTS_SERVICE_ACCOUNT_JSON?.trim());
  if (!hasCreds) {
    return json({ ok: false, fallback: true });
  }

  const body = await readJson<{ text?: string }>(request);
  const text = cleanTtsText(body.text);
  if (!text) throw new HttpError("Пустой текст для озвучки", 400);

  const reserved = await reserveMonthlyChars(env.DB, user.id, text.length).catch(() => false);
  if (!reserved) {
    return json({ ok: false, fallback: true, reason: "monthly_cap" });
  }

  const [primaryVoice, fallbackVoice] = selectGoogleTtsVoices(user.sex);
  try {
    let audio = await synthesizeGoogle(env, text, primaryVoice);
    if (!audio) {
      audio = await synthesizeGoogle(env, text, fallbackVoice);
    }
    if (!audio) {
      await refundMonthlyChars(env.DB, user.id, text.length);
      return json({ ok: false, fallback: true });
    }
    return new Response(audio.buffer as ArrayBuffer, {
      status: 200,
      headers: {
        "content-type": "audio/mpeg",
        "cache-control": "no-store",
      },
    });
  } catch {
    await refundMonthlyChars(env.DB, user.id, text.length);
    return json({ ok: false, fallback: true });
  }
});
