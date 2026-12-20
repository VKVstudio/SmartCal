import { demoMedicalParse } from "../../../shared/demo";
import { isDataUrlImage } from "../../../shared/photo";
import { MEDICAL_LAB_SYSTEM_PROMPT } from "../../../shared/prompts";
import { sanitizeRussianText } from "../../../shared/sanitize";
import type { MarkerStatus, MedicalMarker } from "../../../shared/types";
import { isDemoAi } from "../../lib/env";
import { json, withUser } from "../../lib/handler";
import { HttpError, readJson } from "../../lib/http";
import { completeJson } from "../../lib/openrouter";
import { enforceAiRateLimit } from "../../lib/ratelimit";
import { getSettings, userToday } from "../../lib/store";

const ALLOWED_STATUS: MarkerStatus[] = ["normal", "low", "high", "attention"];
const MAX_LAB_BYTES = 4_000_000;
const MAX_LAB_DATA_URL_LEN = Math.ceil((MAX_LAB_BYTES * 4) / 3) + 128;

function isAllowedDataUrl(value: string): boolean {
  return isDataUrlImage(value) || /^data:application\/pdf;base64,/i.test(value);
}

/**
 * Parses a lab report photo or PDF into a DRAFT table of markers for explicit user confirmation.
 * Privacy guarantee: the uploaded file is NEVER stored in D1 or R2.
 */
export const onRequestPost = withUser(async ({ request, env, user }) => {
  const settings = await getSettings(env.DB, user.id);
  if (!settings.module_medical) {
    throw new HttpError("Модуль «Медпоказатели и анализы» выключен в профиле", 403);
  }

  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  const contentType = request.headers.get("content-type") || "";
  let dataUrl = "";
  let isPdf = false;

  if (contentType.includes("application/json")) {
    const body = await readJson<{ image?: string }>(request, MAX_LAB_BYTES);
    dataUrl = String(body.image || "").trim();
    if (dataUrl.length > MAX_LAB_DATA_URL_LEN) {
      throw new HttpError("Файл слишком большой (максимум 4 МБ).", 413);
    }
    isPdf = /^data:application\/pdf;base64,/i.test(dataUrl);
  } else {
    const form = await request.formData().catch(() => null);
    const file = form?.get("image");
    if (file && typeof file !== "string") {
      if (file.size > MAX_LAB_BYTES) throw new HttpError("Файл слишком большой (максимум 4 МБ).", 413);
      const mime = file.type || (file.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "image/jpeg");
      isPdf = mime === "application/pdf";
      const bytes = new Uint8Array(await file.arrayBuffer());
      let bin = "";
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
      dataUrl = `data:${mime};base64,${btoa(bin)}`;
    }
  }

  if (!dataUrl || !isAllowedDataUrl(dataUrl)) {
    throw new HttpError("Прикрепите фото бланка (JPEG, PNG, WebP) или PDF", 400);
  }

  if (isDemoAi(env)) {
    const draft = demoMedicalParse(today);
    return json({ ...draft, demo: true, source_deleted: true, file_kind: isPdf ? "pdf" : "image" });
  }

  await enforceAiRateLimit(env.DB, user.id, env);

  try {
    const completion = await completeJson(
      env,
      [
        { role: "system", content: MEDICAL_LAB_SYSTEM_PROMPT },
        {
          role: "user",
          content: [
            { type: "text", text: "Прочитай таблицу показателей с бланка анализов и верни JSON-черновик." },
            isPdf
              ? { type: "file", file: { filename: "lab.pdf", file_data: dataUrl } }
              : { type: "image_url", image_url: { url: dataUrl } },
          ],
        },
      ],
      { task: "vision", temperature: 0.1, maxTokens: 1600 },
    );
    const raw = (completion.json ?? {}) as { measured_at?: string; markers?: unknown[] };
    const defaultDate = typeof raw.measured_at === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.measured_at) ? raw.measured_at : today;
    const markers: MedicalMarker[] = (Array.isArray(raw.markers) ? raw.markers : [])
      .map((entry): MedicalMarker | null => {
        if (!entry || typeof entry !== "object") return null;
        const r = entry as Record<string, unknown>;
        const name = sanitizeRussianText(String(r.name || "")).slice(0, 80);
        const value = String(r.value ?? "").trim().slice(0, 40);
        if (!name || !value) return null;
        const st = String(r.status || "normal").toLowerCase();
        return {
          name,
          value,
          unit: sanitizeRussianText(String(r.unit || "")).slice(0, 24),
          measured_at: typeof r.measured_at === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.measured_at) ? r.measured_at : defaultDate,
          reference_range: String(r.reference_range || "").trim().slice(0, 40),
          status: ALLOWED_STATUS.includes(st as MarkerStatus) ? (st as MarkerStatus) : "normal",
        };
      })
      .filter((m): m is MedicalMarker => m !== null);

    return json({ measured_at: defaultDate, markers, demo: false, model: completion.model, source_deleted: true });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError("Не удалось распознать бланк. Попробуйте чёткое фото (JPEG/PNG) или введите значения вручную.", 502);
  }
});
