import { demoRecalcItems } from "../../../shared/demo";
import { RECALC_SYSTEM_PROMPT, recalcUserPrompt } from "../../../shared/prompts";
import { normalizeItem, parseRecognition, recognitionLooksValid } from "../../../shared/recognition";
import type { RecognitionItem } from "../../../shared/types";
import { isDemoAi } from "../../lib/env";
import { json, withUser } from "../../lib/handler";
import { HttpError, readJson } from "../../lib/http";
import { completeJson } from "../../lib/openrouter";
import { enforceAiRateLimit } from "../../lib/ratelimit";
import { sanitizeText } from "../../lib/validate";

/**
 * Fast text-only recalculation of an analyzed draft.
 * Never re-sends the photo — sends only compact items JSON + user correction to FAST_RECALC_MODEL.
 */
export const onRequestPost = withUser(async ({ request, env, user }) => {
  const body = await readJson<{ items?: unknown[]; correction?: string }>(request);
  const correction = sanitizeText(body.correction, 400);
  if (!correction) throw new HttpError("Опишите, что нужно поправить", 400);

  const currentItems = (Array.isArray(body.items) ? body.items : [])
    .map((raw) => normalizeItem(raw))
    .filter((it): it is RecognitionItem => it !== null);
  if (!currentItems.length) throw new HttpError("Нет позиций для пересчёта", 400);

  if (isDemoAi(env)) {
    const result = demoRecalcItems(currentItems, correction);
    return json({ ...result, demo: true, model: "demo-local" });
  }

  await enforceAiRateLimit(env.DB, user.id, env);

  try {
    const compact = currentItems.map((it) => ({
      name: it.name,
      grams: it.grams,
      per_100g: it.per_100g,
      source: it.source,
    }));
    const completion = await completeJson(
      env,
      [
        { role: "system", content: RECALC_SYSTEM_PROMPT },
        { role: "user", content: recalcUserPrompt(JSON.stringify(compact), correction) },
      ],
      { task: "recalc", temperature: 0.1, maxTokens: 1200 },
    );
    const parsed = parseRecognition(completion.json, "estimated", {
      userComment: correction,
      userSpecifiedGrams: /\d+\s*(г|гр|грамм|шт)/.test(correction.toLowerCase()),
    });
    if (!recognitionLooksValid(parsed) || !parsed.items.length) {
      throw new Error("invalid_recalc");
    }
    return json({ ...parsed, demo: false, model: completion.model });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    // Graceful local fallback so user never loses their edits
    const fallback = demoRecalcItems(currentItems, correction);
    return json({ ...fallback, demo: true, model: "demo-fallback" });
  }
});
