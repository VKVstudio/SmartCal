/**
 * Russian copy sanitizer for dish names, coach tips, and workout plans.
 * Strips typos, unclosed trailing parentheses, system leaks, and stray English words.
 */

const DISH_TYPO_MAP: Array<[RegExp, string]> = [
  [/моцарэлла/gi, "моцарелла"],
  [/моцарэлл/gi, "моцарелл"],
  [/моцарела/gi, "моцарелла"],
  [/тёрый/gi, "тёртый"],
  [/терый/gi, "тёртый"],
  [/творгог/gi, "творог"],
  [/творог\s+нежирн[а-яё]*/gi, "творог 0%"],
  [/чоко[\s-]?пай/gi, "Choco-Pie"],
  [/хлебецы/gi, "хлебцы"],
  [/карбонат/gi, "карбонад"],
  [/сосись?к/gi, "сосиск"],
  [/яишниц/gi, "яичниц"],
  [/омлетик/gi, "омлет"],
  [/утреней/gi, "утренней"],
  [/йогур(?=$|[^\p{L}])/giu, "йогурт"],
  [/шаурм(?=$|[^\p{L}])/giu, "шаурма"],
];

const SYSTEM_LEAKS: RegExp[] = [
  /итоговые\s+калории\s+пересчита(?:ет|л)\s+сервер\.?/gi,
  /сначала\s+дай\s+per_?100g[^.]*\.?/gi,
  /отвечай\s+только\s+валидным\s+json[^.]*\.?/gi,
  /омлет\s+из\s+яичной\s+основы/gi,
  /\b(?:protein_g|fat_g|carbs_g|fiber_g|kcal_target|satiety_profile|health_state|goal_mode|meal_type)\b/gi,
];

const ENGLISH_REPLACEMENTS: Array<[RegExp, string]> = [
  [/(?:^|(?<=[^\p{L}]))не\s+forbid(?=$|[^\p{L}])/giu, "не запрещает"],
  [/\bforbid\b/gi, "запрещать"],
  [/\bgentle\b/gi, "мягкий"],
  [/\bmobility\b/gi, "подвижность"],
  [/\blonger\s+loop\b/gi, "более длинный круг"],
  [/(?:^|(?<=[^\p{L}]))в\s+leisure(?=$|[^\p{L}])/giu, "в спокойном темпе"],
  [/\bleisure\b/gi, "спокойный темп"],
  [/\brecovery\b/gi, "восстановление"],
  [/\bwalking_only\b/gi, "только ходьба"],
  [/\bhome_bodyweight\b/gi, "свой вес дома"],
  [/\bhome_gear\b/gi, "домашний инвентарь"],
  [/\bgym\b/gi, "тренажёрный зал"],
  [/\bmoderate\b/gi, "умеренный"],
  [/\bsteady\b/gi, "ровный"],
  [/\bbeginner\b/gi, "начальный"],
  [/\bintermediate\b/gi, "средний"],
  [/\badvanced\b/gi, "опытный"],
  [/(?:^|(?<=[^\p{L}]))кардио\s+walk(?=$|[^\p{L}])/giu, "бодрая ходьба"],
  [/\bcooldown\b/gi, "заминка"],
  [/\bwarm[\s-]?up\b/gi, "разминка"],
  [/\bworkout\b/gi, "тренировка"],
  [/\bcheck[\s-]?in\b/gi, "чек-ин"],
  [/\bstretch(?:ing)?\b/gi, "растяжка"],
  [/\bcore\b/gi, "мышцы кора"],
  [/новая\s+маршрута/gi, "новый маршрут"],
  [/та\s+прогулка/gi, "прогулка"],
  [/когда\s+уже\s+накормишься/gi, "если всё ещё хочется есть"],
];

export function stripSystemLeaks(text: string): string {
  let out = String(text || "");
  for (const re of SYSTEM_LEAKS) {
    out = out.replace(re, "");
  }
  return out.replace(/\s{2,}/g, " ").trim();
}

export function sanitizeDishName(raw: string): string {
  let out = stripSystemLeaks(raw);
  // Strip any unclosed trailing parenthesis of any length, e.g. "(шо" or "(с соусом терияки"
  out = out.replace(/\s*\([^)]*$/, "");
  out = out.replace(/\s*\(\s*\)/g, "");
  for (const [re, rep] of DISH_TYPO_MAP) {
    out = out.replace(re, rep);
  }
  out = out.replace(/\s{2,}/g, " ").replace(/^[,\s·-]+|[,\s·-]+$/g, "").trim();
  if (!out) return "";
  return out.charAt(0).toLocaleUpperCase("ru-RU") + out.slice(1);
}

export function sanitizeRussianText(raw: string): string {
  let out = stripSystemLeaks(raw);
  for (const [re, rep] of ENGLISH_REPLACEMENTS) {
    out = out.replace(re, rep);
  }
  for (const [re, rep] of DISH_TYPO_MAP) {
    out = out.replace(re, rep);
  }
  out = out.replace(/[\u4e00-\u9fff\u3400-\u4dbf]+/g, "");
  out = out.replace(/—/g, "-");
  out = out.replace(/[`*_]+/g, "");
  out = out.replace(/\s+([,.!?;:])/g, "$1");
  out = out.replace(/\s{2,}/g, " ").trim();
  return out;
}

export function sanitizeNotes(raw: string): string {
  return sanitizeRussianText(raw)
    .replace(/с\s+учётом\s+сковороды\s+на\s+плите/gi, "на сковороде")
    .trim();
}

/** Check whether user-facing coach/workout text still contains unexpected Latin words. */
export function findStrayEnglishWords(text: string): string[] {
  const allowed = new Set(["smartcal", "choco", "pie", "orion", "sofya", "pdf"]);
  const matches = text.match(/\b[A-Za-z][A-Za-z0-9_-]{2,}\b/g) || [];
  return [...new Set(matches.filter((w) => !allowed.has(w.toLowerCase())))];
}
