import { demoRecognizePhoto } from "../../../shared/demo";
import { applyPhotoOutcome, collectImagePayloads, isDataUrlImage, parsePhotoMode, photoModePrompt } from "../../../shared/photo";
import { photoUserPrompt, PHOTO_SYSTEM_PROMPT } from "../../../shared/prompts";
import { recognitionLooksValid } from "../../../shared/recognition";
import { isDemoAi } from "../../lib/env";
import { json, withUser } from "../../lib/handler";
import { HttpError, readJson } from "../../lib/http";
import { completeJson } from "../../lib/openrouter";
import { enforceAiRateLimit } from "../../lib/ratelimit";
import { recentFoodNames } from "../../lib/store";

const MAX_IMAGE_BYTES = 2_000_000;
const MAX_DATA_URL_LEN = Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 128;
const MAX_JSON_PHOTO_BYTES = 8 * 1024 * 1024;

function bytesToDataUrl(bytes: Uint8Array, mime: string): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

async function fileToDataUrl(file: File): Promise<string> {
  if (file.size > MAX_IMAGE_BYTES) throw new HttpError("Фото слишком большое (максимум 2 МБ). Сожмите его ещё раз.", 413);
  const mime = file.type || "image/jpeg";
  return bytesToDataUrl(new Uint8Array(await file.arrayBuffer()), mime);
}

async function readPhotoRequest(request: Request): Promise<{ images: string[]; comment: string; mode: ReturnType<typeof parsePhotoMode> }> {
  const contentType = request.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const body = await readJson<{
      image?: string;
      images?: string[];
      comment?: string;
      mode?: string;
    }>(request, MAX_JSON_PHOTO_BYTES);
    const images = collectImagePayloads(body.image, body.images);
    if (!images.length) throw new HttpError("Прикрепите фото", 400);
    for (const image of images) {
      if (image.length > MAX_DATA_URL_LEN) {
        throw new HttpError("Фото слишком большое (максимум 2 МБ). Сожмите его ещё раз.", 413);
      }
      if (!isDataUrlImage(image)) {
        throw new HttpError("Нужно фото в формате JPEG, PNG или WebP", 400);
      }
    }
    return { images, comment: String(body.comment || "").slice(0, 500), mode: parsePhotoMode(body.mode) };
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new HttpError("Прикрепите фото", 400);
  }
  const comment = String(form.get("comment") || "").slice(0, 500);
  const mode = parsePhotoMode(form.get("mode"));
  const files: File[] = [];
  const single = form.get("image");
  if (single && typeof single !== "string") files.push(single);
  for (const entry of form.getAll("images")) {
    if (entry && typeof entry !== "string") files.push(entry);
  }
  const jsonImages = collectImagePayloads(form.get("image"), form.getAll("images").filter((entry) => typeof entry === "string"));
  const images = [...(await Promise.all(files.map(fileToDataUrl))), ...jsonImages.filter(isDataUrlImage)];
  if (!images.length) throw new HttpError("Прикрепите фото", 400);
  return { images: images.slice(0, 4), comment, mode };
}

export const onRequestPost = withUser(async ({ request, env, user }) => {
  const { images, comment, mode } = await readPhotoRequest(request);

  if (isDemoAi(env)) {
    const result = applyPhotoOutcome(demoRecognizePhoto(comment), mode, comment);
    return json({ ...result, demo: true, model: "demo-local", source: "photo", raw_input: comment });
  }

  await enforceAiRateLimit(env.DB, user.id, env);
  const memory = (await recentFoodNames(env.DB, user.id)).join(", ");

  try {
    const completion = await completeJson(
      env,
      [
        { role: "system", content: PHOTO_SYSTEM_PROMPT },
        {
          role: "user",
          content: [
            { type: "text", text: photoUserPrompt(memory, comment, photoModePrompt(mode)) },
            ...images.map((url) => ({ type: "image_url", image_url: { url } })),
          ],
        },
      ],
      { task: "vision", temperature: 0.15 },
    );
    const parsed = applyPhotoOutcome(completion.json, mode, comment);
    if (!recognitionLooksValid(parsed)) throw new Error("invalid_recognition");
    return json({ ...parsed, demo: false, model: completion.model, source: "photo", raw_input: comment });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError("Не получилось распознать фото. Попробуйте ещё раз или запишите текстом.", 502);
  }
});
