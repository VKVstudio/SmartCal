export type MedicalProfileId =
  | "upper_gi"
  | "biliary"
  | "sibo_ibs"
  | "ctd_joints"
  | "ms_neuro"
  | "hemorrhoids";

export interface ActiveMedicalRule {
  id: MedicalProfileId;
  label: string;
  flare: boolean;
  summary: string;
}

export interface MedicalFlags {
  noValsalva: boolean;
  noOverheating: boolean;
  protectJoints: boolean;
  postMealPause: boolean;
  gentleGi: boolean;
  avoidHighFodmapDairy: boolean;
  flareMode: boolean;
}

export interface MedicalGuidance {
  profiles: ActiveMedicalRule[];
  nutritionRules: string[];
  nutritionAvoid: string[];
  workoutRules: string[];
  workoutForbidden: string[];
  flags: MedicalFlags;
}

const FLARE_RE = /(?:^|[^\p{L}])(обострени\p{L}*|об-е|спазм\p{L}*|кровит|кровотечен\p{L}*)(?=$|[^\p{L}])/iu;

function pushUnique(target: string[], items: string[]) {
  for (const item of items) {
    if (!target.includes(item)) target.push(item);
  }
}

/**
 * Deterministic, anonymized clinical safety engine.
 * Converts free-text user health conditions/notes into strict nutrition & workout guardrails
 * so safety never depends solely on a compact LLM's recall.
 * Informational only: never diagnoses, prescribes supplements, or changes therapy.
 */
export function analyzeMedicalProfile(
  conditionsText = "",
  notesText = "",
  markersText = "",
): MedicalGuidance {
  const combined = `${conditionsText}\n${notesText}\n${markersText}`.toLowerCase();
  const profiles: ActiveMedicalRule[] = [];
  const nutritionRules: string[] = [];
  const nutritionAvoid: string[] = [];
  const workoutRules: string[] = [];
  const workoutForbidden: string[] = [];
  const flags: MedicalFlags = {
    noValsalva: false,
    noOverheating: false,
    protectJoints: false,
    postMealPause: false,
    gentleGi: false,
    avoidHighFodmapDairy: false,
    flareMode: FLARE_RE.test(combined),
  };

  if (!combined.trim()) {
    return { profiles, nutritionRules, nutritionAvoid, workoutRules, workoutForbidden, flags };
  }

  // 1. Upper GI / duodenogastric reflux / gastritis / dyspepsia
  if (/гастродуоденит|гастрит|дуоденогастральн|рефлюкс|гэрб|диспепси|диспенси|(?:^|[^\p{L}])дгр(?=$|[^\p{L}])/iu.test(combined)) {
    const flare = /гастродуоденит[^\n;.]{0,40}обострени|дгр[^\n;.]{0,30}обострени|рефлюкс[^\n;.]{0,30}обострени|гастрит[^\n;.]{0,30}обострени/iu.test(combined);
    flags.gentleGi = true;
    flags.postMealPause = true;
    profiles.push({
      id: "upper_gi",
      label: "Щадящий режим ЖКТ",
      flare,
      summary: "Дробные тёплые порции 4–5 раз/день, пауза перед нагрузкой и сном.",
    });
    pushUnique(nutritionRules, [
      "Дробное питание небольшими порциями 4–5 раз в день без переедания.",
      "Тёплая пища (не горячая и не ледяная), мягкая термообработка: варка, пар, тушение, запекание без корочки.",
      "Не ложиться 2–3 часа после еды.",
    ]);
    pushUnique(nutritionAvoid, [
      "жареное, острое, кислое и копчёное",
      "газированные напитки и крепкий кофе натощак",
      "большие перерывы между едой и объёмные порции за раз",
    ]);
    pushUnique(workoutRules, [
      "Делай паузу не менее 1,5–2 часов после еды перед движением.",
    ]);
    pushUnique(workoutForbidden, [
      "глубокие наклоны головой вниз и скручивания на полный желудок",
    ]);
  }

  // 2. Biliary tract / sphincter of Oddi / sludge / cholecystitis
  if (/джвп|дсо|сфинктер\p{L}*\s+одди|биллиардн|билиарн|сладж|холецистит|желчн/iu.test(combined)) {
    const flare = /дсо[^\n;.]{0,30}(?:обострени|об-е)|одди[^\n;.]{0,40}обострени|спазм\p{L}*\s+сфинктер|джвп[^\n;.]{0,30}(?:обострени|об-е)/iu.test(combined);
    flags.gentleGi = true;
    flags.postMealPause = true;
    profiles.push({
      id: "biliary",
      label: "Желчеотток и дробный режим",
      flare,
      summary: "Приёмы каждые 3–4 ч, умеренные жиры ровно по дню (без «0 г» и без жирных ударов).",
    });
    pushUnique(nutritionRules, [
      "Регулярные приёмы пищи каждые 3–4 часа без голодания дольше 5 часов.",
      "Умеренные полезные жиры равномерно по дню (без полного исключения жира, но и без порций >20–25 г жира за один раз).",
      flare
        ? "При спазме/обострении: максимально мягкие блюда (пар, тушение, пюре-текстуры), минимум грубой сырой клетчатки."
        : "Предпочитай варку, пар и тушение; овощи чаще термически обработанные.",
    ]);
    pushUnique(nutritionAvoid, [
      "тугоплавкие и жареные жиры, жирные соусы и фастфуд",
      "копчёности, алкоголь и ледяные напитки",
      "резкие желчегонные продукты и голодание",
    ]);
    if (flare) {
      pushUnique(workoutForbidden, [
        "резкие прыжки, тряска и интенсивные упражнения на пресс в период спазма",
      ]);
    }
  }

  // 3. SIBO / IBS / bloating
  if (/сибр|срк|метеоризм|вздут|дисфункц\p{L}*\s+кишечн/iu.test(combined)) {
    flags.gentleGi = true;
    flags.avoidHighFodmapDairy = true;
    profiles.push({
      id: "sibo_ibs",
      label: "Мягкий low-FODMAP (СИБР/СРК)",
      flare: flags.flareMode,
      summary: "Без цельного молока, лука, чеснока, бобовых и капусты; ориентир на переносимость.",
    });
    pushUnique(nutritionRules, [
      "Мягкий low-FODMAP по переносимости: рис, овсянка, картофель, кабачок, морковь, яйца, индейка/курица, белая рыба, безлактозные или зрелые сыры малыми порциями.",
      "Отмечай индивидуальные реакции на конкретные продукты — переносимость при СИБР/СРК индивидуальна.",
    ]);
    pushUnique(nutritionAvoid, [
      "цельное молоко и обычный мягкий творог/йогурт с лактозой в больших порциях",
      "сырой лук и чеснок, бобовые, белокочанная капуста",
      "яблоки, груши и виноград большими порциями, полиолы (сорбит/ксилит) и газировка",
    ]);
  }

  // 4. Connective tissue dysplasia / arthritis / joints
  if (/дисплази\p{L}*\s+соединительн|(?:^|[^\p{L}])дст(?=$|[^\p{L}])|артрит|гипермобильн|сустав/iu.test(combined)) {
    const flare = /артрит[^\n;.]{0,30}обострени/iu.test(combined);
    flags.protectJoints = true;
    profiles.push({
      id: "ctd_joints",
      label: "Защита суставов (ДСТ / артрит)",
      flare,
      summary: "Стабилизация, изометрия и средняя амплитуда; без прыжков и переразгибания.",
    });
    pushUnique(nutritionRules, [
      "Стабильный полноценный белок каждый день и овощи/фрукты с витамином C (без самоназначения БАДов).",
    ]);
    pushUnique(workoutRules, [
      "Акцент на стабилизацию суставов, изометрию, спокойный контролируемый темп в средней амплитуде, ходьбу и плавание.",
    ]);
    pushUnique(workoutForbidden, [
      "прыжки, берпи, бег по твёрдому покрытию и ударная нагрузка",
      "глубокие баллистические растяжки, шпагаты и переразгибание суставов в крайних точках",
    ]);
  }

  // 5. Multiple sclerosis / immunomodulatory therapy
  if (/рассеянн\p{L}*\s+склероз|(?:^|[^\p{L}])g35(?=$|[^\p{L}])|окревус|окрелизумаб|edss|питрс/iu.test(combined)) {
    flags.noOverheating = true;
    profiles.push({
      id: "ms_neuro",
      label: "Без перегрева и паузы (РС)",
      flare: false,
      summary: "Прохлада, вода, короткие блоки с отдыхом; без ВИИТ, сырых продуктов и иммуностимуляторов.",
    });
    pushUnique(nutritionRules, [
      "Противовоспалительный рацион: рыба (омега-3), овощи, цельные продукты и достаточный белок.",
      "Пищевая безопасность на иммунотерапии: избегай сырой рыбы/мяса, яиц всмятку из непроверенных источников и непастеризованных продуктов.",
      "Запрещено советовать иммуностимуляторы, травяные «усилители иммунитета» или изменение назначенной терапии.",
    ]);
    pushUnique(nutritionAvoid, [
      "сырая рыба, сырое мясо и непастеризованные молочные продукты",
      "иммуностимуляторы и непроверенные травяные добавки",
    ]);
    pushUnique(workoutRules, [
      "Строго избегай перегрева: прохладное помещение, вода рядом, никаких тренировок в жару или до отказа.",
      "Дроби нагрузку на короткие блоки с паузами отдыха; приоритет — ходьба, баланс/координация и спокойная силовая.",
      "В дни усталости снижай объём нагрузки на 30–50% без чувства вины.",
    ]);
    pushUnique(workoutForbidden, [
      "ВИИТ/табата, интервальные тренировки до изнеможения, спринт и интенсивный бег с перегревом",
    ]);
  }

  // 6. Hemorrhoids / bleeding episodes
  if (/геморро|кровоточ/iu.test(combined)) {
    const flare = /геморро[^\n;.]{0,40}(?:обострени|кровит|кровотечен)|кровоточ/iu.test(combined);
    flags.noValsalva = true;
    profiles.push({
      id: "hemorrhoids",
      label: "Без натуживания и мягкий стул",
      flare,
      summary: "Ровный выдох без задержки дыхания, вода и мягкая клетчатка; без тяжёлых приседов/пресса.",
    });
    pushUnique(nutritionRules, [
      "Профилактика запоров: регулярная вода в течение дня и мягкая растворимая клетчатка (овсянка, тушёные овощи, киви, чернослив по переносимости).",
      "При периодических кровопотерях держи фокус на белке и пищевых источниках железа (контроль ферритина и гемоглобина с врачом, без самоназначения препаратов).",
    ]);
    pushUnique(nutritionAvoid, [
      "острое, алкоголь и избыток кофеина",
      "тяжёлые крепящие переедания в период обострения",
    ]);
    pushUnique(workoutRules, [
      "Ровный выдох на каждом усилии без задержки дыхания; приоритет — спокойная ходьба.",
      "В периоды обострения или кровоточивости — только спокойная прогулка и щадящий режим.",
    ]);
    pushUnique(workoutForbidden, [
      "натуживание (приём Вальсальвы) и задержка дыхания под нагрузкой",
      "тяжёлые приседания с весом/штангой, становая тяга и резкий рост внутрибрюшного давления",
      "тяжёлые упражнения на пресс/скручивания и велотренажёр с жёстким седлом",
    ]);
  }

  return { profiles, nutritionRules, nutritionAvoid, workoutRules, workoutForbidden, flags };
}

export function formatMedicalGuidanceForPrompt(
  guidance: MedicalGuidance | undefined | null,
  mode: "advice" | "workout",
): string {
  if (!guidance || !guidance.profiles.length) return "";
  const labels = guidance.profiles
    .map((p) => `${p.label}${p.flare ? " (активно/обострение)" : ""}`)
    .join(", ");

  if (mode === "workout") {
    const lines = [`Активные защитные протоколы: ${labels}.`];
    if (guidance.workoutRules.length) {
      lines.push(`ОБЯЗАТЕЛЬНО соблюдать: ${guidance.workoutRules.join(" ")}`);
    }
    if (guidance.workoutForbidden.length) {
      lines.push(`СТРОГО ИСКЛЮЧИТЬ: ${guidance.workoutForbidden.join("; ")}.`);
    }
    lines.push("Не ставь диагнозы, не назначай лекарства/БАДы и не предлагай менять терапию.");
    return lines.join("\n");
  }

  const lines = [`Активные защитные протоколы: ${labels}.`];
  if (guidance.nutritionRules.length) {
    lines.push(`Принципы питания: ${guidance.nutritionRules.join(" ")}`);
  }
  if (guidance.nutritionAvoid.length) {
    lines.push(`НЕ советовать: ${guidance.nutritionAvoid.join("; ")}.`);
  }
  lines.push("Пиши мягко и справочно: не ставь диагнозы, не назначай БАДы/иммуностимуляторы и не предлагай менять терапию.");
  return lines.join("\n");
}
