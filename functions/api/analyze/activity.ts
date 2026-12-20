import { buildActivityVisionPrompt } from "../../../shared/context";
import { ACTIVITY_VISION_SYSTEM_PROMPT, TICWATCH_MOBVOI_VISION_HINT } from "../../../shared/prompts";
import { extractJsonObject } from "../../../shared/recognition";
import { isDemoAi } from "../../lib/env";

function toBase64(bytes: ArrayBuffer): string {
  const arr = new Uint8Array(bytes);
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < arr.length; i += chunk) {
    bin += String.fromCharCode(...arr.subarray(i, i + chunk));
  }
  return btoa(bin);
}
import { json, withUser } from "../../lib/handler";
import { HttpError } from "../../lib/http";
import { completeJson } from "../../lib/openrouter";
import { enforceAiRateLimit } from "../../lib/ratelimit";
import { getSettings, userToday } from "../../lib/store";

function optInt(v: unknown, min: number, max: number): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return Math.round(n);
}

export const onRequestPost = withUser(async ({ request, env, user }) => {
  const settings = await getSettings(env.DB, user.id);
  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");

  if (isDemoAi(env)) {
    return json({
      demo: true,
      model: "demo-local",
      parsed: {
        date: today,
        steps: 6420,
        active_minutes: 34,
        resting_hr: 62,
        stress_score: 38,
        sleep_minutes: 415,
        sleep_quality: 4,
        confidence: 0.75,
        notes:
          settings.device_preset === "ticwatch_mobvoi"
            ? "Демо-разбор (Mobvoi Health / Sleep as Android)"
            : "Демо-разбор скриншота активности",
      },
    });
  }

  const form = await request.formData();
  const file = form.get("image");
  if (!(file instanceof File) || !file.size) {
    throw new HttpError("Выбери скриншот из галереи", 400);
  }
  const bytes = await file.arrayBuffer();
  const base64 = toBase64(bytes);
  const dataUrl = `data:${file.type || "image/jpeg"};base64,${base64}`;

  const system =
    settings.device_preset === "ticwatch_mobvoi"
      ? `${ACTIVITY_VISION_SYSTEM_PROMPT}\n\n${TICWATCH_MOBVOI_VISION_HINT}`
      : ACTIVITY_VISION_SYSTEM_PROMPT;

  await enforceAiRateLimit(env.DB, user.id, env);
  const completion = await completeJson(
    env,
    [
      { role: "system", content: system },
      {
        role: "user",
        content: [
          { type: "text", text: buildActivityVisionPrompt(settings.device_preset) },
          { type: "image_url", image_url: { url: dataUrl } },
        ],
      },
    ],
    { task: "vision", temperature: 0.1, maxTokens: 500 },
  );

  const raw = (typeof completion.json === "string" ? extractJsonObject(completion.json) : completion.json) as Record<
    string,
    unknown
  >;
  const dateStr = typeof raw?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : today;

  return json({
    demo: false,
    model: completion.model,
    parsed: {
      date: dateStr,
      steps: optInt(raw?.steps, 0, 100000),
      active_minutes: optInt(raw?.active_minutes, 0, 720),
      resting_hr: optInt(raw?.resting_hr, 30, 150),
      stress_score: optInt(raw?.stress_score, 0, 100),
      sleep_minutes: optInt(raw?.sleep_minutes, 0, 1080),
      sleep_quality: optInt(raw?.sleep_quality, 1, 5),
      confidence: typeof raw?.confidence === "number" ? raw.confidence : 0.7,
      notes: typeof raw?.notes === "string" ? raw.notes.slice(0, 160) : "",
    },
  });
});
