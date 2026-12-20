import { demoRecognizeText } from "../../../shared/demo";
import { TEXT_SYSTEM_PROMPT, textUserPrompt } from "../../../shared/prompts";
import { parseRecognition, recognitionLooksValid } from "../../../shared/recognition";
import { isDemoAi } from "../../lib/env";
import { json, withUser } from "../../lib/handler";
import { HttpError, readJson } from "../../lib/http";
import { completeJson } from "../../lib/openrouter";
import { enforceAiRateLimit } from "../../lib/ratelimit";
import { recentFoodNames } from "../../lib/store";
import { sanitizeText } from "../../lib/validate";

export const onRequestPost = withUser(async ({ request, env, user }) => {
  const body = await readJson<{ text?: string; source?: string }>(request);
  const text = sanitizeText(body.text, 500);
  if (!text) throw new HttpError("Напишите, что вы съели", 400);
  const source = body.source === "voice" ? "voice" : "text";

  if (isDemoAi(env)) {
    const result = demoRecognizeText(text);
    return json({ ...result, demo: true, model: "demo-local", source, raw_input: text });
  }

  await enforceAiRateLimit(env.DB, user.id, env);
  const memory = (await recentFoodNames(env.DB, user.id)).join(", ");

  try {
    const completion = await completeJson(
      env,
      [
        { role: "system", content: TEXT_SYSTEM_PROMPT },
        { role: "user", content: textUserPrompt(text, memory) },
      ],
      { task: "text", temperature: 0.15 },
    );
    const parsed = parseRecognition(completion.json, "estimated", { userComment: text });
    if (!recognitionLooksValid(parsed)) throw new Error("invalid_recognition");
    return json({ ...parsed, demo: false, model: completion.model, source, raw_input: text });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError("Не получилось разобрать текст. Попробуйте переформулировать.", 502);
  }
});
