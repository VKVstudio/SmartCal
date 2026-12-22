import type { HealthState } from "./types";

export type MedicalProfileId =
  | "upper_gi"
  | "biliary"
  | "sibo_ibs"
  | "ctd_joints"
  | "ms_neuro"
  | "hemorrhoids"
  | "iron_deficiency"
  | "shoulder_injury";

export interface ActiveMedicalRule {
  id: MedicalProfileId;
  label: string;
  flare: boolean;
  summary: string;
}

export interface MedicalFlags {
  noValsalva: boolean;
  noStraining: boolean;
  noAxialLoad: boolean;
  noDeepSquatDeadlift: boolean;
  noSaddle: boolean;
  noOverheating: boolean;
  heatSensitive: boolean;
  fatigable: boolean;
  protectJoints: boolean;
  noHyperextension: boolean;
  noImpact: boolean;
  noEndRangeStretch: boolean;
  noHeavyAxial: boolean;
  noDeepKneeLoad: boolean;
  postMealPause: boolean;
  noHeadDown: boolean;
  noAbdominalCompression: boolean;
  gentleGi: boolean;
  regularFractionalMeals: boolean;
  fatNotZero: boolean;
  gentleFiber: boolean;
  avoidHighFodmapDairy: boolean;
  ironDeficiency: boolean;
  protectShoulder: boolean;
  noOverhead: boolean;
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

function stripNegatedOrHistoricalFlareClauses(text: string): string {
  return text
    .replace(/полн\p{L}*\s+клиническ\p{L}*\s+ремисси\p{L}*|в\s+ремисси\p{L}*/giu, " ")
    .replace(/\(\s*[^)]*(?:реже|редк\p{L}*|при\s+обострени\p{L}*)[^)]*\)/giu, " ")
    .replace(
      /(?:^|[^\p{L}])(?:вне|без|после|в\s+прошлом|ранее(?:\s+(?:было|были))?)(?:\s+(?:признаков|фазы|было|были))?\s+(?:обострени\p{L}*|кровотечен\p{L}*|кровит|спазм\p{L}*)/giu,
      " ",
    )
    .replace(
      /(?:обострени\p{L}*|кровотечен\p{L}*|кровит|спазм\p{L}*)[^.;,\n]{0,20}(?:прошл\p{L}*|прекратил\p{L}*|нет|отсутств\p{L}*|в\s+прошлом|ранее)/giu,
      " ",
    );
}

function stripHistoricalLesionClauses(text: string): string {
  return text
    .replace(
      /(?:^|[^\p{L}])в\s+(?:январ|феврал|март|апрел|ма[ея]|июн|июл|август|сентябр|октябр|ноябр|декабр)\p{L}*[^.;,\n]{0,80}/giu,
      " ",
    )
    .replace(
      /(?:^|[^\p{L}])(?:ранее|в\s+прошлом|был\p{L}*)[^.;,\n]{0,40}(?:активн\p{L}*\s+очаг\p{L}*|очаг\p{L}*\s+на\s+мрт)/giu,
      " ",
    )
    .replace(
      /(?:активн\p{L}*\s+очаг\p{L}*|очаг\p{L}*\s+на\s+мрт)[^.;,\n]{0,40}без\s+ухудшен\p{L}*/giu,
      " ",
    )
    .replace(/(?:нет|без|отсутств\p{L}*)\s+(?:новых\s+|активн\p{L}*\s+)?очаг\p{L}*[^.;,\n]{0,25}/giu, " ");
}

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
  healthState: HealthState = "calm",
): MedicalGuidance {
  const combined = `${conditionsText}\n${notesText}\n${markersText}`.toLowerCase();
  const flareText = stripNegatedOrHistoricalFlareClauses(combined);
  const explicitFlare = healthState === "flare";
  const profiles: ActiveMedicalRule[] = [];
  const nutritionRules: string[] = [];
  const nutritionAvoid: string[] = [];
  const workoutRules: string[] = [];
  const workoutForbidden: string[] = [];
  const flags: MedicalFlags = {
    noValsalva: false,
    noStraining: false,
    noAxialLoad: false,
    noDeepSquatDeadlift: false,
    noSaddle: false,
    noOverheating: false,
    heatSensitive: false,
    fatigable: false,
    protectJoints: false,
    noHyperextension: false,
    noImpact: false,
    noEndRangeStretch: false,
    noHeavyAxial: false,
    noDeepKneeLoad: false,
    postMealPause: false,
    noHeadDown: false,
    noAbdominalCompression: false,
    gentleGi: false,
    regularFractionalMeals: false,
    fatNotZero: false,
    gentleFiber: false,
    avoidHighFodmapDairy: false,
    ironDeficiency: false,
    protectShoulder: false,
    noOverhead: false,
    flareMode: explicitFlare || FLARE_RE.test(flareText),
  };

  if (!combined.trim()) {
    return { profiles, nutritionRules, nutritionAvoid, workoutRules, workoutForbidden, flags };
  }

  // 1. Upper GI / duodenogastric reflux / gastritis / dyspepsia / nausea & vomiting
  const hasUpperGi = /гастродуоденит|гастрит|дуоденогастральн|рефлюкс|гэрб|диспепси|диспенси|(?:^|[^\p{L}])дгр(?=$|[^\p{L}])/iu.test(combined);
  const hasNauseaOrVomiting = /рвот|тошнот|эмезис/iu.test(combined);
  if (hasUpperGi || hasNauseaOrVomiting) {
    const flare =
      explicitFlare ||
      hasNauseaOrVomiting ||
      /гастродуоденит[^\n;.]{0,40}обострени|дгр[^\n;.]{0,30}обострени|рефлюкс[^\n;.]{0,30}обострени|гастрит[^\n;.]{0,30}обострени/iu.test(flareText);
    flags.gentleGi = true;
    flags.postMealPause = true;
    flags.noHeadDown = true;
    flags.noAbdominalCompression = true;
    flags.regularFractionalMeals = true;
    if (hasNauseaOrVomiting) flags.flareMode = true;
    profiles.push({
      id: "upper_gi",
      label: hasNauseaOrVomiting ? "Щадящий режим ЖКТ (тошнота / рвота)" : "Щадящий режим ЖКТ",
      flare,
      summary: hasNauseaOrVomiting
        ? "Микропорции тёплой мягкой пищи, питьё мелкими глотками, без давления по дефициту калорий."
        : "Дробные тёплые порции 4-5 раз в день, пауза 90+ мин перед нагрузкой и сном.",
    });
    pushUnique(nutritionRules, [
      "Дробное питание небольшими порциями 4-5 раз в день без переедания.",
      "Тёплая пища (не горячая и не ледяная), мягкая термообработка: варка, пар, тушение, запекание без корочки.",
      "Не ложиться 2-3 часа после еды.",
    ]);
    if (hasNauseaOrVomiting) {
      pushUnique(nutritionRules, [
        "При тошноте и рвоте: микропорции тёплой щадящей пищи, питьё воды или некрепкого тёплого чая мелкими глотками для регидратации.",
        "В дни тошноты и рвоты нет давления по дефициту калорий и норме белка: ориентир только на комфорт и переносимость.",
        "Повторяющуюся рвоту важно обсуждать с гастроэнтерологом (приложение даёт только справочные подсказки).",
      ]);
    }
    pushUnique(nutritionAvoid, [
      "жареное, острое, кислое и копчёное",
      "газированные напитки и крепкий кофе натощак",
      "большие перерывы между едой и объёмные порции за раз",
    ]);
    pushUnique(workoutRules, [
      "Делай паузу не менее 90 минут после еды перед движением.",
    ]);
    pushUnique(workoutForbidden, [
      "глубокие наклоны головой вниз и сдавливание живота после еды",
    ]);
  }

  // 2. Biliary tract / sphincter of Oddi / sludge / cholecystitis
  if (/джвп|дсо|сфинктер\p{L}*\s+одди|биллиардн|билиарн|сладж|холецистит|желчн/iu.test(combined)) {
    const flare =
      explicitFlare ||
      /дсо[^\n;.]{0,30}(?:обострени|об-е)|одди[^\n;.]{0,40}обострени|спазм\p{L}*\s+сфинктер|джвп[^\n;.]{0,30}(?:обострени|об-е)/iu.test(flareText);
    flags.gentleGi = true;
    flags.postMealPause = true;
    flags.regularFractionalMeals = true;
    flags.fatNotZero = true;
    profiles.push({
      id: "biliary",
      label: "Желчеотток и дробный режим",
      flare,
      summary: "Приёмы каждые 3-4 ч, жиры ровно по дню (0,6-0,8 г/кг, без обнуления и без жирных ударов).",
    });
    pushUnique(nutritionRules, [
      "Регулярные приёмы пищи каждые 3-4 часа без голодания дольше 5 часов.",
      "Не роняй жиры в ноль: ориентир 0,6-0,8 г/кг в день равномерно (не более 20-25 г за приём).",
      flare
        ? "При обострении: максимально мягкие блюда (пар, тушение, пюре-текстуры), без жареного и тугоплавких жиров."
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
    const flare = explicitFlare || flags.flareMode;
    flags.gentleGi = true;
    flags.avoidHighFodmapDairy = true;
    flags.gentleFiber = true;
    profiles.push({
      id: "sibo_ibs",
      label: "Мягкий low-FODMAP (СИБР/СРК)",
      flare,
      summary: flare
        ? "В обострении только термически обработанная щадящая клетчатка, без сырых овощей, молока, лука и бобовых."
        : "Без цельного молока, лука, чеснока, бобовых и капусты; не завышать сырую клетчатку.",
    });
    pushUnique(nutritionRules, [
      flare
        ? "В обострении упор на термически обработанную щадящую клетчатку (варёный рис, овсянка, тушёный кабачок и морковь), без жёсткой нормы сырой клетчатки."
        : "Мягкий low-FODMAP по переносимости: рис, овсянка, картофель, кабачок, морковь, яйца, индейка/курица, белая рыба, безлактозные сыры малыми порциями.",
      "Отмечай индивидуальные реакции на конкретные продукты: переносимость при СИБР и СРК индивидуальна.",
    ]);
    pushUnique(nutritionAvoid, [
      "цельное молоко и обычный мягкий творог/йогурт с лактозой в больших порциях",
      "сырой лук и чеснок, бобовые, белокочанная капуста",
      "яблоки, груши и виноград большими порциями, полиолы (сорбит/ксилит) и газировка",
    ]);
  }

  // 4. Connective tissue dysplasia / arthritis / joints / knee
  const hasCtdOrArthritis = /дисплази\p{L}*\s+соединительн|(?:^|[^\p{L}])с?дст(?=$|[^\p{L}])|артрит|гипермобильн|сустав/iu.test(combined);
  const hasKnee = /колен|мениск|гонартроз/iu.test(combined);
  if (hasCtdOrArthritis || hasKnee) {
    const flare = explicitFlare || /(?:артрит|колен\p{L}*|мениск)[^\n;.]{0,30}обострени/iu.test(flareText);
    flags.protectJoints = true;
    flags.noHyperextension = true;
    flags.noImpact = true;
    flags.noEndRangeStretch = true;
    flags.noHeavyAxial = true;
    if (hasKnee) flags.noDeepKneeLoad = true;
    profiles.push({
      id: "ctd_joints",
      label: hasKnee && !hasCtdOrArthritis ? "Бережный режим для коленей" : "Защита суставов (СДСТ / артрит)",
      flare,
      summary: hasKnee
        ? "Упор на ягодицы, заднюю цепь, верх тела и кор; без прыжков, ударной нагрузки и глубоких приседов."
        : "Стабилизация, изометрия и средняя амплитуда; без прыжков, переразгибания и предельной растяжки.",
    });
    pushUnique(nutritionRules, [
      "Стабильный полноценный белок каждый день и овощи/фрукты с витамином C (без самоназначения БАДов).",
    ]);
    pushUnique(workoutRules, [
      hasKnee
        ? "Бережный режим для коленей: акцент на ягодицы, заднюю цепь, верх тела и кор, контролируемый темп в комфортной амплитуде без боли."
        : "Акцент на мышечный корсет, стабилизацию суставов, изометрию, спокойный контролируемый темп в средней амплитуде, ходьбу и плавание.",
    ]);
    pushUnique(workoutForbidden, [
      "прыжки, берпи, бег по твёрдому покрытию и ударная нагрузка",
      hasKnee
        ? "глубокие приседания, резкие выпады и скручивающая нагрузка на колено"
        : "глубокие пассивные растяжки, шпагаты, переразгибание суставов и тяжёлая осевая нагрузка",
    ]);
  }

  // 5. Multiple sclerosis / immunomodulatory therapy
  if (/рассеянн\p{L}*\s+склероз|(?:^|[^\p{L}])g35(?=$|[^\p{L}])|окревус|окрелизумаб|ритуксимаб|ацеллби|реддитукс|непереносим\p{L}*\s+жар|edss|питрс/iu.test(combined)) {
    const lesionText = stripHistoricalLesionClauses(combined);
    const activeLesion = /активн\p{L}*\s+очаг|очаг\p{L}*\s+на\s+мрт/iu.test(lesionText);
    const hasMsRemission = /полн\p{L}*\s+клиническ\p{L}*\s+ремисси|в\s+ремисси|ремисси/iu.test(combined);
    const activeRelapseOrFatigue = /(?:^|[^\p{L}])(?:обострени\p{L}*|утомляем\p{L}*|хроническ\p{L}*\s+усталост)/iu.test(flareText);
    const flare = explicitFlare || activeLesion;
    const hardMsBlock = flare || !hasMsRemission || activeRelapseOrFatigue;
    flags.heatSensitive = true;
    flags.noOverheating = hardMsBlock;
    flags.fatigable = hardMsBlock;
    if (activeLesion) flags.flareMode = true;
    profiles.push({
      id: "ms_neuro",
      label: activeLesion
        ? "Без перегрева и стресса (РС, активный очаг)"
        : hardMsBlock
          ? "Без перегрева и паузы (РС)"
          : "Контроль охлаждения (РС, ремиссия)",
      flare,
      summary: activeLesion
        ? "Усиленно бережный режим: прохлада, вода, короткие блоки без перегрузок, стресса и тренировок до отказа."
        : hardMsBlock
          ? "Охлаждающий режим, вода, короткие блоки, усилие не выше 6/10; без тренировок до отказа и ВИИТ."
          : "Спокойный тренировочный режим в прохладном зале, вода рядом и паузы между подходами.",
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
    if (hardMsBlock) {
      pushUnique(workoutRules, [
        "Строго избегай перегрева (особенно при +22 °C и выше): прохладное помещение, вода рядом, никаких тренировок в жару или до отказа.",
        "Дроби нагрузку на короткие блоки с паузами отдыха, держи субъективное усилие не выше 6 из 10.",
        "При усталости, жаре или недосыпе снижай объём нагрузки на 30-50% без чувства вины.",
      ]);
      if (flare) {
        pushUnique(workoutRules, [
          "Дополнительная бережность при активности по МРТ или обострении: никаких стрессовых перегрузок, перегрева и тренировок до отказа.",
        ]);
      }
      pushUnique(workoutForbidden, [
        "ВИИТ/табата, интервальные тренировки до изнеможения, спринт и интенсивный бег с перегревом",
      ]);
    } else {
      pushUnique(workoutRules, [
        "Пей воду на тренировке, поддерживай прохладу в зале и делай комфортные паузы между подходами.",
      ]);
    }
  }

  // 6. Hemorrhoids / prolapse / bleeding episodes
  if (/геморро|кровоточ|выпаден\p{L}*\s+узл/iu.test(combined)) {
    const advancedOrProlapse = /iii\s*стад|3\s*стад|iv\s*стад|4\s*стад|выпаден\p{L}*\s+узл|вправлен/iu.test(combined);
    const activeProlapseFlare = /выпаден\p{L}*\s+узл[^\n;.]{0,25}(?:сейчас|остр|кровит|обострени|боль)|остр\p{L}*\s+(?:геморро|тромбоз|выпаден)/iu.test(flareText);
    const flare =
      explicitFlare ||
      activeProlapseFlare ||
      /геморро[^\n;.]{0,40}(?:обострени|кровит|кровотечен)|(?:^|[^\p{L}])кровит(?=$|[^\p{L}])/iu.test(flareText);
    const strictLoadBan = flare;
    flags.noValsalva = strictLoadBan;
    flags.noStraining = strictLoadBan;
    flags.noAxialLoad = strictLoadBan;
    flags.noDeepSquatDeadlift = strictLoadBan;
    flags.noSaddle = strictLoadBan;
    profiles.push({
      id: "hemorrhoids",
      label: flare
        ? advancedOrProlapse
          ? "Без натуживания и осевой нагрузки (обострение)"
          : "Без натуживания (обострение)"
        : "Ровный выдох и мягкий стул (ремиссия)",
      flare,
      summary: flare
        ? "В обострении: без натуживания, осевых весов, глубоких приседаний и жёсткого седла; только спокойная ходьба и мягкое движение."
        : "Ровный выдох на усилии без задержки дыхания, вода и мягкая клетчатка; без жёстких ограничений в зале.",
    });
    pushUnique(nutritionRules, [
      "Профилактика запоров: регулярная вода в течение дня и мягкая растворимая клетчатка (овсянка, тушёные овощи, киви, чернослив по переносимости).",
      "При периодических кровопотерях держи фокус на белке и пищевых источниках железа (контроль ферритина и гемоглобина с врачом, без самоназначения препаратов).",
    ]);
    pushUnique(nutritionAvoid, [
      "острое, алкоголь и избыток кофеина",
      "тяжёлая, крепящая пища и переедание в период обострения",
    ]);
    pushUnique(workoutRules, [
      "Выдох на усилии без задержки дыхания.",
      flare
        ? "Сейчас фаза обострения: исключи рост внутрибрюшного давления, осевые веса, глубокие приседания и жёсткое седло; оставляй спокойную ходьбу и дыхание."
        : "В спокойном состоянии ориентируйся на технику дыхания без задержки воздуха на пике усилия.",
    ]);
    if (strictLoadBan) {
      pushUnique(workoutForbidden, [
        "натуживание (приём Вальсальвы) и задержка дыхания под нагрузкой",
        "тяжёлые приседания с весом/штангой, становая тяга и резкий рост внутрибрюшного давления",
        "тяжёлые упражнения на пресс/скручивания и велотренажёр или гребля с жёстким седлом",
      ]);
    }
  }

  // 7. Low ferritin / iron deficiency / anemia
  const ferritinMatch = combined.match(/(?:ферритин|ferritin)[^0-9\n;.]{0,16}(\d+(?:[.,]\d+)?)/i);
  const parsedFerritin = ferritinMatch ? Number(ferritinMatch[1].replace(",", ".")) : null;
  const hasExplicitIronIssue =
    /(?:низк\p{L}*|снижен\p{L}*|дефицит|нехватк\p{L}*|ниже\s+норм|low)[^\n;.]{0,20}(?:ферритин|ferritin|желез|гемоглобин)|(?:ферритин|ferritin)[^\n;.]{0,25}(?:низк\p{L}*|снижен|ниже|дефицит|low)|анеми|железодефицит|дефицит\s+желез/iu.test(
      combined,
    );
  const hasLowFerritinNumber = parsedFerritin != null && Number.isFinite(parsedFerritin) && parsedFerritin > 0 && parsedFerritin < 40;
  const saysNormalIron = /(?:ферритин|ferritin)[^\n;.]{0,20}(?:в\s+норме|нормальн)/iu.test(combined) && !hasLowFerritinNumber;
  if ((hasExplicitIronIssue || hasLowFerritinNumber) && !saysNormalIron) {
    const severe = explicitFlare || (parsedFerritin != null && parsedFerritin < 15);
    flags.ironDeficiency = true;
    flags.fatigable = true;
    profiles.push({
      id: "iron_deficiency",
      label: parsedFerritin != null ? `Низкий ферритин (${parsedFerritin})` : "Низкий ферритин / железо",
      flare: severe,
      summary: "Мягкий дефицит, достаточный белок и умеренные нагрузки без истощения.",
    });
    pushUnique(nutritionRules, [
      "При низком ферритине не уходи в жёсткий дефицит калорий: телу нужны энергия и белок для восстановления запасов железа.",
      "Включай источники белка и железа, а чай и кофе лучше выносить на 40–60 минут после еды (витамин C из овощей и ягод помогает усвоению).",
    ]);
    pushUnique(workoutRules, [
      "При низком ферритине избегай изматывающего кардио и работы до отказа: спокойная ходьба и умеренные силовые с паузами отдыха.",
    ]);
  }

  // 8. Shoulder injury / fracture / rotator cuff / dislocation
  if (/плеч\p{L}*|ключ\p{L}*|вращательн\p{L}*\s+манжет|ротаторн|вывих\p{L}*\s+плеч|перелом\p{L}*\s+плеч|shoulder/iu.test(combined)) {
    const flare = explicitFlare || /слом|перелом|остр|болит|недавн|вывих|надрыв|разрыв/iu.test(combined);
    flags.protectShoulder = true;
    flags.noOverhead = true;
    profiles.push({
      id: "shoulder_injury",
      label: "Бережный режим для плеч",
      flare,
      summary: "Акцент на ноги, кор и стабильность лопатки без лишней нагрузки на плечи.",
    });
    pushUnique(workoutRules, [
      flare
        ? "Плечо в активном восстановлении: упор на ноги, кор, спокойную ходьбу и мягкую стабилизацию лопатки без боли."
        : "Бережный режим для плеча: средняя комфортная амплитуда, контроль лопаток, без рывков и дискомфорта.",
      "Перед увеличением нагрузки на плечевой пояс обязательно ориентируйся на отсутствие боли и рекомендации врача или реабилитолога.",
      "В заголовках и заметках плана не упоминай травму и запреты: подавай программу спокойно и позитивно как сильную работу на ноги, кор и стабильность.",
    ]);
    pushUnique(workoutForbidden, [
      "жимы над головой и армейский жим",
      "отжимания от пола, брусья, подтягивания и жим лёжа",
      "тяжёлые тяги верхнего блока и тяжёлые тяги в наклоне",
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
