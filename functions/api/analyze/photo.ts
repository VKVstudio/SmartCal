import { demoRecognizePhoto } from "../../../shared/demo";
import { photoUserPrompt, PHOTO_SYSTEM_PROMPT } from "../../../shared/prompts";
import { parseRecognition, recognitionLooksValid } from "../../../shared/recognition";
import { isDemoAi } from "../../lib/env";
import { json, withUser } from "../../lib/handler";
import { HttpError } from "../../lib/http";
import { completeJson } from "../../lib/openrouter";

export const onRequestPost = withUser(async ({ request, env }) => {
  const form = await request.formData();
  const file = form.get("image");
  const comment = String(form.get("comment") || "");
  if (!file || typeof file === "string") throw new HttpError("Прикрепите фото", 400);
  if (file.size > 2_500_000) throw new HttpError("Фото слишком большое, сожмите его ещё раз", 400);

  if (isDemoAi(env)) {
    const result = demoRecognizePhoto(comment);
    return json({ ...result, demo: true, model: "demo-local", source: "photo", raw_input: comment });
  }

  const buffer = await file.arrayBuffer();
  const mime = file.type || "image/jpeg";
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  const dataUrl = `data:${mime};base64,${btoa(binary)}`;

  try {
    const completion = await completeJson(env, [
      { role: "system", content: PHOTO_SYSTEM_PROMPT },
      {
        role: "user",
        content: [
          { type: "text", text: photoUserPrompt("", comment) },
          { type: "image_url", image_url: { url: dataUrl } },
        ],
      },
    ]);
    const parsed = parseRecognition(completion.json);
    if (!recognitionLooksValid(parsed)) throw new Error("invalid_recognition");
    return json({ ...parsed, demo: false, model: completion.model, source: "photo", raw_input: comment });
  } catch {
    throw new HttpError("Не получилось распознать фото. Попробуйте ещё раз или запишите текстом.", 502);
  }
});
