import { demoRecognizeText } from "../../../shared/demo";
import { TEXT_SYSTEM_PROMPT, textUserPrompt } from "../../../shared/prompts";
import { parseRecognition, recognitionLooksValid } from "../../../shared/recognition";
import { isDemoAi } from "../../lib/env";
import { json, withUser } from "../../lib/handler";
import { HttpError, readJson } from "../../lib/http";
import { completeJson } from "../../lib/openrouter";
import { recentFoodNames } from "../../lib/store";

export const onRequestPost = withUser(async ({ request, env, user }) => {
  const body = await readJson<{ text?: string; source?: string }>(request);
  const text = (body.text || "").trim();
  if (!text) throw new HttpError("Напишите или скажите, что съели", 400);
  const source = body.source === "voice" ? "voice" : "text";

  if (isDemoAi(env)) {
    const result = demoRecognizeText(text);
    return json({ ...result, demo: true, model: "demo-local", source, raw_input: text });
  }

  const memory = (await recentFoodNames(env.DB, user.id)).join(", ");
  try {
    const completion = await completeJson(env, [
      { role: "system", content: TEXT_SYSTEM_PROMPT },
      { role: "user", content: textUserPrompt(text, memory) },
    ]);
    const parsed = parseRecognition(completion.json, "estimated");
    if (!recognitionLooksValid(parsed)) throw new Error("invalid_recognition");
    return json({ ...parsed, demo: false, model: completion.model, source, raw_input: text });
  } catch {
    throw new HttpError("Не получилось разобрать текст. Попробуйте короче или иначе.", 502);
  }
});
