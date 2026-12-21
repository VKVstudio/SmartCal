import type { MedicalFlags } from "./medical-rules";
import type { TrainingVenue, WorkoutKind } from "./types";

export type ContraFlag =
  | "noValsalva"
  | "noStraining"
  | "noAxialLoad"
  | "noDeepSquatDeadlift"
  | "noSaddle"
  | "noOverheating"
  | "noImpact"
  | "noHyperextension"
  | "noEndRangeStretch"
  | "noHeadDown"
  | "noAbdominalCompression"
  | "noHeavyAxial"
  | "protectShoulder"
  | "noOverhead";

export interface BreathingPlan {
  inhale_sec: number;
  hold_sec: number;
  exhale_sec: number;
  cycles: number;
  total_sec: number;
}

export interface ExerciseItem {
  id: string;
  title: string;
  venues: TrainingVenue[];
  kind: WorkoutKind;
  category: string;
  defaultDurationMin: number;
  params: {
    sets: string;
    reps: string;
    tempo: string;
    rest: string;
  };
  start: string;
  breathing: string;
  mistakes: string[];
  easierId?: string;
  saferId?: string;
  contraFlags: ContraFlag[];
  breathingPlan?: BreathingPlan;
  image?: string;
  level?: "gentle" | "athletic";
}

/** Formats numbers with non-breaking space thousands separator (e.g. 10 000). */
export function formatRuNumber(value: number): string {
  return new Intl.NumberFormat("ru-RU").format(Math.round(value));
}

export function formatRuRange(min: number, max: number): string {
  return `${formatRuNumber(min)}–${formatRuNumber(max)}`;
}

/**
 * Single source of truth for effective daily step target across Today, Workouts, and rules.
 * Softens target in flare mode so pages never contradict each other.
 */
export function effectiveStepGoal(
  stepsMin: number,
  stepsMax: number,
  healthState?: "calm" | "flare" | null,
): { min: number; max: number; isFlare: boolean; label: string } {
  const safeMin = Math.max(1000, Math.round(stepsMin));
  const safeMax = Math.max(safeMin, Math.round(stepsMax));
  if (healthState === "flare") {
    const flareMin = Math.min(4500, Math.max(2500, Math.round((safeMin * 0.5) / 500) * 500));
    const flareMax = Math.min(6500, Math.max(flareMin + 1500, Math.round((safeMax * 0.55) / 500) * 500));
    return { min: flareMin, max: flareMax, isFlare: true, label: formatRuRange(flareMin, flareMax) };
  }
  return { min: safeMin, max: safeMax, isFlare: false, label: formatRuRange(safeMin, safeMax) };
}

/**
 * Calm walking step estimate: ~75-90 steps/min.
 * 20 min -> 1 500–1 800, 40 min -> 3 000–3 600.
 */
export function walkStepsRange(minutes: number, pace: "calm" | "steady" = "calm"): {
  min: number;
  max: number;
  label: string;
} {
  const m = Math.max(5, Math.round(minutes));
  const lowRate = pace === "steady" ? 90 : 75;
  const highRate = pace === "steady" ? 105 : 90;
  const min = Math.round((m * lowRate) / 50) * 50;
  const max = Math.round((m * highRate) / 50) * 50;
  return { min, max, label: `${formatRuRange(min, max)} шагов` };
}

/**
 * Splits daily targeted walk duration into comfortable blocks (15–40 min),
 * separating everyday baseline steps (~1 200 sedentary/WFH) from intentional walks.
 */
export function splitWalkBlocks(
  dailyStepsMin: number,
  opts: { gentle?: boolean; flare?: boolean; hasOtherWorkout?: boolean; everydayBaseline?: number } = {},
): number[] {
  const gentle = Boolean(opts.gentle);
  const flare = Boolean(opts.flare);
  const hasOther = Boolean(opts.hasOtherWorkout);
  if (flare) {
    return dailyStepsMin >= 6000 ? [15, 15] : [15];
  }
  const everyday = opts.everydayBaseline ?? 1200;
  const neededWalkSteps = Math.max(1500, Math.min(7500, Math.max(0, dailyStepsMin - everyday)));
  const rawMin = Math.round(neededWalkSteps / 82.5 / 5) * 5;
  const totalMin = Math.max(15, Math.min(hasOther ? 60 : 85, rawMin));
  const maxSingle = gentle ? 30 : 40;
  if (totalMin <= maxSingle) return [totalMin];
  if (totalMin <= maxSingle * 2) {
    const first = Math.ceil(totalMin / 2 / 5) * 5;
    const second = Math.max(15, totalMin - first);
    return [first, second];
  }
  const base = Math.floor(totalMin / 3 / 5) * 5;
  const rem = totalMin - base * 3;
  return [base + (rem >= 5 ? 5 : 0), base + (rem >= 10 ? 5 : 0), base].map((m) => Math.max(15, m));
}

/** Exact breathing block duration calculated deterministically in code. */
export function buildBreathingPlan(
  inhale_sec: number,
  hold_sec: number,
  exhale_sec: number,
  cycles: number,
): BreathingPlan {
  const total_sec = (inhale_sec + hold_sec + exhale_sec) * cycles;
  return { inhale_sec, hold_sec, exhale_sec, cycles, total_sec };
}

export const DAY_FOCUS_POOL = [
  "Ритм шагов",
  "Мягкая опора",
  "Лёгкость в спине",
  "Спокойная сила",
  "Ровный темп",
  "Движение и дыхание",
  "Восстановление сил",
  "Баланс и осанка",
  "Плавная подвижность",
  "Свободный маршрут",
];

export const EXERCISES: ExerciseItem[] = [
  // --- Walks / Outdoor & Recovery ---
  {
    id: "walk_calm_20",
    title: "Спокойная прогулка 20 мин",
    venues: ["outdoor", "mixed"],
    kind: "walk",
    category: "Ходьба",
    defaultDurationMin: 20,
    params: { sets: "1 блок", reps: "20 мин", tempo: "75-90 шагов/мин", rest: "по самочувствию" },
    start: "Встань ровно, макушка тянется вверх, плечи опущены, руки свободно двигаются вдоль тела.",
    breathing: "Ровное дыхание носом, разговорный темп без одышки. Если устал, замедлись на 2 минуты.",
    mistakes: [
      "Сутулость и взгляд в телефон - держи подбородок параллельно земле.",
      "Слишком широкий шаг - ставь стопу мягко с пятки на носок под собой.",
    ],
    saferId: "walk_home_15",
    contraFlags: [],
  },
  {
    id: "walk_calm_30",
    title: "Прогулка в ровном темпе 30 мин",
    venues: ["outdoor", "mixed"],
    kind: "walk",
    category: "Ходьба",
    defaultDurationMin: 30,
    params: { sets: "1 блок", reps: "30 мин", tempo: "75-90 шагов/мин", rest: "пауза 2 мин в середине" },
    start: "Корпус прямой, лопатки слегка собраны без напряжения, стопы смотрят вперёд.",
    breathing: "Спокойный вдох на 3 шага, плавный выдох на 3-4 шага.",
    mistakes: [
      "Слишком быстрый старт - первые 5 минут всегда иди медленнее.",
      "Зажатые плечи и кулаки - расслабь кисти и шею.",
    ],
    easierId: "walk_calm_20",
    saferId: "walk_home_15",
    contraFlags: [],
  },
  {
    id: "walk_calm_40",
    title: "Длинная спокойная прогулка 40 мин",
    venues: ["outdoor", "mixed"],
    kind: "walk",
    category: "Ходьба",
    defaultDurationMin: 40,
    params: { sets: "1-2 блока", reps: "40 мин", tempo: "75-90 шагов/мин", rest: "3 мин воды и отдыха" },
    start: "Удобная обувь, лёгкий шаг без спешки, мягкая работа рук.",
    breathing: "Дыши ровно и свободно. В тёплую погоду держи воду под рукой.",
    mistakes: [
      "Попытка пройти всё без остановки при усталости - разбей на 2 выхода по 20 минут.",
      "Отказ от воды в тёплый день - делай по 2-3 глотка каждые 15 минут.",
    ],
    easierId: "walk_calm_20",
    saferId: "walk_calm_30",
    contraFlags: [],
  },
  {
    id: "walk_cool_25",
    title: "Прогулка в тени 25 мин с паузами",
    venues: ["outdoor", "mixed"],
    kind: "walk",
    category: "Ходьба",
    defaultDurationMin: 25,
    params: { sets: "2 блока", reps: "по 12 мин", tempo: "спокойный", rest: "2-3 мин в тени" },
    start: "Выбери прохладное время дня и теневой маршрут. Спина прямая, плечи расслаблены.",
    breathing: "Ровное дыхание без спешки, короткий глоток прохладной воды в паузе.",
    mistakes: [
      "Выход в самый жаркий час - лучше утром или после заката.",
      "Игнорирование усталости - заверши блок раньше, если стало жарко.",
    ],
    easierId: "walk_home_15",
    saferId: "breath_box_calm",
    contraFlags: [],
  },
  {
    id: "walk_home_15",
    title: "Ходьба дома на месте 15 мин",
    venues: ["home", "mixed", "gym"],
    kind: "walk",
    category: "Ходьба дома",
    defaultDurationMin: 15,
    params: { sets: "3 блока", reps: "по 5 мин", tempo: "спокойный", rest: "1 мин" },
    start: "Проветри комнату, встань в удобных кроссовках или носках с противоскользящим следом.",
    breathing: "Дыши ровно и глубоко, не задерживай дыхание при подъёме коленей.",
    mistakes: [
      "Высокое выбрасывание коленей с наклоном корпуса - оставляй шаг невысоким и мягким.",
      "Жёсткое приземление на пятки - ставь стопу перекатом.",
    ],
    easierId: "breath_box_calm",
    saferId: "mobility_ankle_hip",
    contraFlags: [],
  },
  {
    id: "walk_treadmill_25",
    title: "Ходьба на дорожке без уклона 25 мин",
    venues: ["gym", "mixed"],
    kind: "walk",
    category: "Ходьба в зале",
    defaultDurationMin: 25,
    params: { sets: "1 блок", reps: "25 мин", tempo: "4-4,5 км/ч", rest: "по желанию" },
    start: "Уклон 0-1%, корпус ровный, не опирайся весом на поручни.",
    breathing: "Разговорный темп, ровный вдох и выдох.",
    mistakes: [
      "Опора руками на поручни - снизь скорость, чтобы идти ровно без поддержки.",
      "Взгляд вниз на экран - смотри вперёд, держи шею свободно.",
    ],
    easierId: "walk_home_15",
    saferId: "walk_calm_20",
    contraFlags: [],
  },
  // --- Breathing & Recovery ---
  {
    id: "breath_box_calm",
    title: "Спокойное дыхание 4-2-6",
    venues: ["home", "outdoor", "gym", "mixed"],
    kind: "recovery",
    category: "Восстановление",
    defaultDurationMin: 5,
    params: { sets: "1 блок", reps: "15 циклов", tempo: "4 с / 2 с / 6 с", rest: "свободно" },
    start: "Сядь удобно с опорой спины, стопы на полу, плечи и челюсть расслаблены.",
    breathing: "Вдох носом 4 сек, мягкая пауза 2 сек, длинный спокойный выдох 6 сек. Итого ровно 3 минуты.",
    mistakes: [
      "Подъём плеч на вдохе - направляй воздух мягко в рёбра и живот.",
      "Насильственная задержка - если кружится голова, убери паузу и дыши 4-0-5.",
    ],
    easierId: "neck_shoulders_release",
    contraFlags: [],
    breathingPlan: buildBreathingPlan(4, 2, 6, 15),
  },
  {
    id: "breath_exhale_long",
    title: "Дыхание с длинным выдохом 4-0-6",
    venues: ["home", "outdoor", "gym", "mixed"],
    kind: "recovery",
    category: "Дыхание",
    defaultDurationMin: 5,
    params: { sets: "1 блок", reps: "18 циклов", tempo: "4 с вдох / 6 с выдох", rest: "нет" },
    start: "Положение сидя или стоя у стены, макушка вверх, грудная клетка раскрыта.",
    breathing: "Плавный вдох 4 сек, без задержки длинный выдох 6 сек. 18 циклов = 3 минуты.",
    mistakes: [
      "Форсированный резкий выдох - выдыхай медленно, словно дуешь на тёплый чай.",
      "Натуживание живота - выдох должен приносить расслабление.",
    ],
    contraFlags: [],
    breathingPlan: buildBreathingPlan(4, 0, 6, 18),
  },
  {
    id: "neck_shoulders_release",
    title: "Мягкая разминка шеи и плеч",
    venues: ["home", "outdoor", "gym", "mixed"],
    kind: "mobility",
    category: "Подвижность",
    defaultDurationMin: 10,
    params: { sets: "2 круга", reps: "8 повторов", tempo: "медленно", rest: "30 с" },
    start: "Сядь или встань прямо, стопы на ширине таза, руки свободно опущены.",
    breathing: "Дыши ровно, на выдохе мягко опускай плечи дальше от ушей.",
    mistakes: [
      "Круги головой с запрокидыванием назад - делай только мягкие повороты и полукруг спереди.",
      "Рывки плечами - двигайся плавно в комфортной амплитуде.",
    ],
    easierId: "breath_exhale_long",
    contraFlags: [],
  },
  {
    id: "thoracic_open_wall",
    title: "Раскрытие грудного отдела у стены",
    venues: ["home", "gym", "mixed"],
    kind: "mobility",
    category: "Подвижность",
    defaultDurationMin: 10,
    params: { sets: "2 подхода", reps: "8 на сторону", tempo: "плавно 3-1-3", rest: "30 с" },
    start: "Встань боком у стены, таз ровный, согнутая рука скользит по стене дугой.",
    breathing: "На раскрытии спокойный вдох в рёбра, на возврате мягкий выдох.",
    mistakes: [
      "Прогиб в пояснице вместо грудного отдела - держи таз неподвижным.",
      "Резкая попытка дотянуться дальше - оставайся в приятной средней амплитуде.",
    ],
    easierId: "neck_shoulders_release",
    contraFlags: ["noEndRangeStretch"],
  },
  {
    id: "mobility_ankle_hip",
    title: "Подвижность голеностопа и таза",
    venues: ["home", "outdoor", "gym", "mixed"],
    kind: "mobility",
    category: "Подвижность",
    defaultDurationMin: 10,
    params: { sets: "2 круга", reps: "10 на сторону", tempo: "ровный", rest: "30 с" },
    start: "Держись рукой за спинку стула или стену для устойчивости.",
    breathing: "Спокойное дыхание без задержки на кругах стопой и мягких отведениях ноги.",
    mistakes: [
      "Потеря равновесия и суета - обопрись о стену, главная цель здесь подвижность.",
      "Боль в суставе - сразу уменьши круг движения.",
    ],
    easierId: "neck_shoulders_release",
    contraFlags: [],
  },
  {
    id: "seated_cat_cow",
    title: "Мягкая волна спины сидя",
    venues: ["home", "gym", "mixed"],
    kind: "mobility",
    category: "Спина",
    defaultDurationMin: 8,
    params: { sets: "2 подхода", reps: "8 повторов", tempo: "медленно", rest: "30 с" },
    start: "Сядь на край устойчивого стула, стопы плотно на полу, ладони на коленях.",
    breathing: "На лёгком раскрытии груди вдох, на мягком округлении выдох.",
    mistakes: [
      "Слишком глубокий прогиб или наклоны вниз головой - амплитуда небольшая и плавная.",
      "Подъём плеч - тяни лопатки мягко вниз.",
    ],
    easierId: "breath_exhale_long",
    contraFlags: ["noHeadDown"],
  },
  {
    id: "scapula_squeeze",
    title: "Сведение лопаток стоя или сидя",
    venues: ["home", "outdoor", "gym", "mixed"],
    kind: "mobility",
    category: "Осанка",
    defaultDurationMin: 10,
    params: { sets: "3 подхода", reps: "12 повторов", tempo: "2 с пауза", rest: "45 с" },
    start: "Корпус ровный, локти мягко согнуты у боков, шея длинная.",
    breathing: "Выдох на плавном сведении лопаток, вдох при возврате.",
    mistakes: [
      "Плечи лезут к ушам - представь, что тянешь лопатки к задним карманам.",
      "Выдвижение головы вперёд - держи подбородок спокойно втянутым.",
    ],
    easierId: "neck_shoulders_release",
    contraFlags: [],
  },
  // --- Safe Strength & Stability (Home / Gym) ---
  {
    id: "wall_pushup",
    title: "Отжимания от стены",
    venues: ["home", "outdoor", "gym", "mixed"],
    kind: "strength",
    category: "Верх тела",
    defaultDurationMin: 12,
    params: { sets: "2-3 подхода", reps: "10-12 повторов", tempo: "2-1-2", rest: "60 с" },
    start: "Ладони на стене на уровне груди, стопы на шаг от стены, тело ровная линия.",
    breathing: "Вдох при сгибании локтей к стене, ровный выдох на отталкивании без задержки.",
    mistakes: [
      "Прогиб в пояснице - слегка подкрути таз и держи корпус ровным.",
      "Локти резко в стороны - веди их под углом около 45 градусов.",
    ],
    easierId: "scapula_squeeze",
    saferId: "scapula_squeeze",
    contraFlags: [],
  },
  {
    id: "towel_row_standing",
    title: "Тяга полотенца или ленты к поясу",
    venues: ["home", "gym", "mixed"],
    kind: "strength",
    category: "Спина",
    defaultDurationMin: 12,
    params: { sets: "3 подхода", reps: "12 повторов", tempo: "2-1-2", rest: "60 с" },
    start: "Стопы на ширине таза, корпус почти прямой или с лёгким наклоном, полотенце натянуто.",
    breathing: "Ровный выдох на тяге к себе, спокойный вдох при выпрямлении рук.",
    mistakes: [
      "Рывки корпусом - работай только лопатками и руками.",
      "Зажатая шея - смотри прямо перед собой, плечи внизу.",
    ],
    easierId: "scapula_squeeze",
    saferId: "scapula_squeeze",
    contraFlags: [],
  },
  {
    id: "balance_single_leg_support",
    title: "Баланс на одной ноге с лёгкой опорой",
    venues: ["home", "outdoor", "gym", "mixed"],
    kind: "mobility",
    category: "Баланс",
    defaultDurationMin: 10,
    params: { sets: "2-3 подхода", reps: "20-30 с на ногу", tempo: "спокойный", rest: "30 с" },
    start: "Встань рядом со стеной или стулом, пальцы легко касаются опоры.",
    breathing: "Дыши ровно и не замирай, взгляд на неподвижной точке впереди.",
    mistakes: [
      "Завал таза в сторону - держи оба крыла таза на одном уровне.",
      "Переразогнутое колено - оставь опорное колено чуть мягким.",
    ],
    easierId: "mobility_ankle_hip",
    contraFlags: [],
  },
  {
    id: "glute_bridge_gentle",
    title: "Ягодичный мост с ровным выдохом",
    venues: ["home", "gym", "mixed"],
    kind: "strength",
    category: "Ягодицы и опора",
    defaultDurationMin: 12,
    params: { sets: "2-3 подхода", reps: "10-12 повторов", tempo: "2-1-2", rest: "60 с" },
    start: "Лёжа на спине (через паузу после еды), стопы на ширине таза, колени согнуты, лопатки на полу.",
    breathing: "На подъёме таза плавный выдох без натуживания, внизу спокойный вдох.",
    mistakes: [
      "Переразгибание в пояснице - поднимай таз только до прямой линии колено-таз-плечи.",
      "Колени сводятся внутрь - мягко держи их над стопами.",
    ],
    easierId: "seated_leg_ext_iso",
    saferId: "balance_single_leg_support",
    contraFlags: ["noValsalva", "noStraining", "noAbdominalCompression"],
  },
  {
    id: "seated_leg_ext_iso",
    title: "Мягкое разгибание голени сидя",
    venues: ["home", "gym", "mixed"],
    kind: "strength",
    category: "Ноги без нагрузки",
    defaultDurationMin: 10,
    params: { sets: "2-3 подхода", reps: "10 на ногу", tempo: "2-2-2", rest: "45 с" },
    start: "Сядь ровно на стул, спина прижата к спинке, стопы на полу.",
    breathing: "Выдох на выпрямлении ноги, вдох на опускании. Без задержки дыхания.",
    mistakes: [
      "Жёсткий замок в колене - не доразгибай сустав до боли и щелчка.",
      "Ускорение рывком - держи верхнюю точку мягко 1-2 секунды.",
    ],
    easierId: "mobility_ankle_hip",
    contraFlags: ["noHyperextension"],
  },
  {
    id: "heel_raise_support",
    title: "Подъёмы на носки у стены",
    venues: ["home", "outdoor", "gym", "mixed"],
    kind: "strength",
    category: "Голеностоп",
    defaultDurationMin: 10,
    params: { sets: "2-3 подхода", reps: "12-15 повторов", tempo: "2-1-2", rest: "45 с" },
    start: "Стопы на ширине таза, руки легко опираются о стену или спинку стула.",
    breathing: "Плавный выдох на подъёме, спокойный вдох на опускании.",
    mistakes: [
      "Завал стопы на внешний край - дави равномерно через основание большого пальца.",
      "Быстрое падение на пятки - опускайся под контролем.",
    ],
    easierId: "mobility_ankle_hip",
    contraFlags: [],
  },
  {
    id: "wall_angel_gentle",
    title: "Скольжение руками вдоль стены",
    venues: ["home", "gym", "mixed"],
    kind: "mobility",
    category: "Осанка",
    defaultDurationMin: 10,
    params: { sets: "2 подхода", reps: "8-10 повторов", tempo: "медленно", rest: "45 с" },
    start: "Спина и затылок мягко касаются стены, стопы на полшага впереди.",
    breathing: "На подъёме рук плавный вдох, на опускании спокойный выдох.",
    mistakes: [
      "Сильный прогиб поясницы - держи её близко к стене.",
      "Боль в плечах - поднимай руки только в удобной средней зоне.",
    ],
    easierId: "scapula_squeeze",
    contraFlags: ["noEndRangeStretch"],
  },
  {
    id: "seated_march_calm",
    title: "Шаги сидя для кровотока",
    venues: ["home", "gym", "mixed"],
    kind: "recovery",
    category: "Лёгкое движение",
    defaultDurationMin: 10,
    params: { sets: "2-3 подхода", reps: "по 60 с", tempo: "спокойный", rest: "45 с" },
    start: "Сядь ровно на край устойчивого стула, плечи расслаблены.",
    breathing: "Свободное ровное дыхание, мягкий подъём колена по очереди.",
    mistakes: [
      "Округление спины - тянись макушкой вверх.",
      "Подъём выше комфортной высоты в тазобедренном суставе - достаточно отрыва стопы на 10-15 см.",
    ],
    easierId: "breath_exhale_long",
    contraFlags: [],
  },
  {
    id: "band_side_step",
    title: "Короткие шаги в сторону с лёгкой лентой",
    venues: ["home", "gym", "mixed"],
    kind: "strength",
    category: "Стабильность таза",
    defaultDurationMin: 12,
    params: { sets: "2-3 подхода", reps: "8-10 на сторону", tempo: "медленно", rest: "60 с" },
    start: "Стопы параллельно, колени чуть мягкие, лента выше колен с лёгким натяжением.",
    breathing: "Выдох на шаге в сторону, вдох при сближении (не своди стопы полностью).",
    mistakes: [
      "Наклон корпуса за ногой - держи плечи спокойно над тазом.",
      "Заваливание коленей внутрь - толкай колени ровно над носками.",
    ],
    easierId: "heel_raise_support",
    saferId: "heel_raise_support",
    contraFlags: ["noStraining"],
  },
  {
    id: "side_lying_clamshell",
    title: "Ракушка лёжа на боку",
    venues: ["home", "gym", "mixed"],
    kind: "strength",
    category: "Стабильность таза",
    defaultDurationMin: 10,
    params: { sets: "2-3 подхода", reps: "10-12 на сторону", tempo: "2-1-2", rest: "45 с" },
    start: "Лёжа на боку, колени согнуты, пятки вместе, корпус и таз ровно.",
    breathing: "Плавный выдох на открытии верхнего колена, вдох при возврате.",
    mistakes: [
      "Откат таза назад - представь, что спина прижата к стене.",
      "Слишком широкая амплитуда - достаточно спокойного подъёма без завала таза.",
    ],
    easierId: "seated_leg_ext_iso",
    contraFlags: ["noAbdominalCompression"],
  },
  {
    id: "chair_squat_controlled",
    title: "Присед к стулу в средней амплитуде",
    venues: ["home", "gym", "mixed"],
    kind: "strength",
    category: "Ноги",
    defaultDurationMin: 12,
    params: { sets: "2-3 подхода", reps: "8-10 повторов", tempo: "3-1-2", rest: "75 с" },
    start: "Встань перед устойчивым стулом, стопы на ширине таза, носки слегка врозь.",
    breathing: "Вдох на плавном опускании, ровный выдох на подъёме без задержки.",
    mistakes: [
      "Плюхаться на стул - касайся сиденья мягко и контролируемо.",
      "Колени уходят внутрь - направляй их по линии носков.",
    ],
    easierId: "seated_leg_ext_iso",
    saferId: "heel_raise_support",
    contraFlags: ["noDeepSquatDeadlift", "noValsalva", "noStraining", "noHeavyAxial"],
  },
  {
    id: "incline_dumbbell_row",
    title: "Тяга гантели с опорой о скамью",
    venues: ["gym", "home", "mixed"],
    kind: "strength",
    category: "Спина",
    defaultDurationMin: 15,
    params: { sets: "3 подхода", reps: "10-12 на руку", tempo: "2-1-2", rest: "60 с" },
    start: "Лёгкий вес, опора коленом и ладонью о скамью, спина ровная.",
    breathing: "Ровный выдох на тяге локтя к тазу, вдох на опускании.",
    mistakes: [
      "Скручивание плеча вверх - корпус остаётся ровным.",
      "Тяга бицепсом вместо спины - веди движение от лопатки.",
    ],
    easierId: "towel_row_standing",
    saferId: "towel_row_standing",
    contraFlags: ["noAxialLoad", "noHeavyAxial", "noStraining", "noValsalva", "protectShoulder"],
  },
  {
    id: "gym_seated_row_machine",
    title: "Тяга блока сидя в тренажёре",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Спина (зал)",
    defaultDurationMin: 15,
    params: { sets: "3 подхода", reps: "10-12 повторов", tempo: "2-1-2", rest: "60-75 с" },
    start: "Спина ровно, грудь касается упора (если есть), плечи опущены.",
    breathing: "Выдох на тяге рукояти к животу, вдох при плавном возврате.",
    mistakes: [
      "Раскачивание поясницей - зафиксируй корпус.",
      "Подъём плеч к ушам - держи лопатки внизу.",
    ],
    easierId: "towel_row_standing",
    saferId: "scapula_squeeze",
    contraFlags: ["noStraining", "noValsalva", "protectShoulder"],
  },
  {
    id: "gym_chest_press_machine",
    title: "Жим от груди в тренажёре",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Грудь (зал)",
    defaultDurationMin: 15,
    params: { sets: "3 подхода", reps: "10-12 повторов", tempo: "2-1-2", rest: "60-75 с" },
    start: "Спина и затылок на спинке, рукояти на уровне середины груди, лёгкий рабочий вес.",
    breathing: "Ровный выдох на жиме вперёд, вдох на возврате, без задержки дыхания.",
    mistakes: [
      "Переразгибание локтей в конце - оставляй локоть слегка мягким.",
      "Отрыв лопаток - держи плечи прижатыми к спинке.",
    ],
    easierId: "wall_pushup",
    saferId: "wall_pushup",
    contraFlags: ["noStraining", "noValsalva", "noHyperextension", "protectShoulder"],
  },
  {
    id: "gym_leg_curl_seated",
    title: "Сгибание ног сидя в тренажёре",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Задняя поверхность бедра",
    defaultDurationMin: 12,
    params: { sets: "2-3 подхода", reps: "12 повторов", tempo: "2-1-2", rest: "60 с" },
    start: "Отрегулируй валик над пятками, плотно прижми спину к спинке.",
    breathing: "Выдох на сгибании, спокойный вдох на возврате.",
    mistakes: [
      "Рывок с разгибанием до щелчка - двигайся плавно.",
      "Отрыв таза - снизь вес на один шаг.",
    ],
    easierId: "seated_leg_ext_iso",
    saferId: "seated_leg_ext_iso",
    contraFlags: ["noStraining", "noValsalva"],
  },
  {
    id: "band_external_rotation",
    title: "Наружное вращение плеча с лёгкой лентой",
    venues: ["home", "gym", "mixed"],
    kind: "strength",
    category: "Стабильность плеч",
    defaultDurationMin: 10,
    params: { sets: "2-3 подхода", reps: "12 на сторону", tempo: "2-1-2", rest: "45 с" },
    start: "Локоть прижат к боку через сложенное полотенце, предплечье параллельно полу.",
    breathing: "Плавный выдох на отведении кисти в сторону, вдох при возврате.",
    mistakes: [
      "Отрыв локтя от корпуса - прижми полотенце мягко, но постоянно.",
      "Поворот всего тела - двигается только предплечье.",
    ],
    easierId: "scapula_squeeze",
    contraFlags: [],
  },
  {
    id: "cool_calf_stretch",
    title: "Мягкая растяжка икр у стены",
    venues: ["home", "outdoor", "gym", "mixed"],
    kind: "recovery",
    category: "Заминка",
    defaultDurationMin: 8,
    params: { sets: "2 подхода", reps: "30 с на ногу", tempo: "без пружины", rest: "20 с" },
    start: "Ладони на стене, одна нога на полшага сзади, пятка мягко тянется к полу.",
    breathing: "Длинный спокойный выдох, плечи расслаблены.",
    mistakes: [
      "Пружинящие рывки - держи мягкое ровное натяжение без боли.",
      "Переразогнутое заднее колено - оставь его комфортным.",
    ],
    easierId: "mobility_ankle_hip",
    contraFlags: ["noEndRangeStretch"],
  },
  {
    id: "posture_chin_tuck",
    title: "Выравнивание шеи (мягкий кивок)",
    venues: ["home", "outdoor", "gym", "mixed"],
    kind: "mobility",
    category: "Шея и осанка",
    defaultDurationMin: 6,
    params: { sets: "2 подхода", reps: "8 повторов", tempo: "2 с фиксация", rest: "30 с" },
    start: "Сядь или встань ровно, взгляд прямо перед собой.",
    breathing: "На лёгком движении подбородка назад выдох, при возврате вдох.",
    mistakes: [
      "Опускание головы вниз - двигайся строго горизонтально.",
      "Сильное напряжение в горле - усилие минимальное, 2 из 10.",
    ],
    easierId: "breath_exhale_long",
    contraFlags: [],
  },
  // --- Athletic Strength Split (Upper / Compound — shoulder-protected) ---
  {
    id: "gym_goblet_squat",
    title: "Присед кубком с гантелью",
    venues: ["gym", "home", "mixed"],
    kind: "strength",
    category: "Ноги (сила)",
    level: "athletic",
    defaultDurationMin: 14,
    params: { sets: "3-4 подхода", reps: "8-12 повторов", tempo: "3-1-1", rest: "90 с" },
    start: "Стопы чуть шире плеч, носки немного врозь, гантель плотно у груди, лопатки собраны.",
    breathing: "Спокойный вдох при опускании таза, уверенный выдох на подъёме без задержки.",
    mistakes: [
      "Отрыв пяток - перенеси опору на всю стопу и слегка раскрой таз.",
      "Завал коленей внутрь - направляй колени по линии носков.",
    ],
    easierId: "chair_squat_controlled",
    saferId: "gym_leg_extension_machine",
    contraFlags: ["protectShoulder", "noValsalva", "noStraining", "noDeepSquatDeadlift", "noHeavyAxial", "noAxialLoad"],
  },
  {
    id: "gym_rdl_dumbbell",
    title: "Румынская тяга с гантелями",
    venues: ["gym", "home", "mixed"],
    kind: "strength",
    category: "Задняя цепь (сила)",
    level: "athletic",
    defaultDurationMin: 14,
    params: { sets: "3-4 подхода", reps: "8-10 повторов", tempo: "3-1-1", rest: "90 с" },
    start: "Стопы на ширине таза, колени чуть мягкие, гантели у бёдер, спина нейтральная.",
    breathing: "Вдох при отведении таза назад, ровный выдох на возврате в стойку.",
    mistakes: [
      "Округление поясницы - останавливайся, когда таз перестаёт уходить назад.",
      "Уход гантелей вперёд - веди их близко к голеням и бёдрам.",
    ],
    easierId: "glute_bridge_gentle",
    saferId: "gym_leg_curl_seated",
    contraFlags: ["protectShoulder", "noValsalva", "noStraining", "noDeepSquatDeadlift", "noHeavyAxial", "noAxialLoad", "noHeadDown"],
  },
  {
    id: "gym_incline_db_press",
    title: "Жим гантелей на наклонной скамье",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Грудь (сила)",
    level: "athletic",
    defaultDurationMin: 14,
    params: { sets: "3-4 подхода", reps: "8-12 повторов", tempo: "2-1-2", rest: "90 с" },
    start: "Скамья под углом 30 градусов, стопы жёстко на полу, лопатки сведены и опущены.",
    breathing: "Вдох на контролируемом опускании гантелей, выдох на жиме вверх.",
    mistakes: [
      "Локти под 90 градусов - держи угол около 45-60 градусов к корпусу.",
      "Сильный прогиб в пояснице - сохраняй контакт таза и верха спины со скамьёй.",
    ],
    easierId: "gym_chest_press_machine",
    saferId: "wall_pushup",
    contraFlags: ["protectShoulder", "noValsalva", "noStraining", "noHyperextension"],
  },
  {
    id: "gym_lat_pulldown",
    title: "Тяга верхнего блока к груди",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Спина (сила)",
    level: "athletic",
    defaultDurationMin: 14,
    params: { sets: "3-4 подхода", reps: "10-12 повторов", tempo: "2-1-2", rest: "75-90 с" },
    start: "Бёдра зафиксированы валиками, хват чуть шире плеч, грудь слегка приподнята.",
    breathing: "Выдох на тяге рукояти к верхней части груди, плавный вдох на возврате.",
    mistakes: [
      "Сильный отклонение корпуса назад - держи угол корпуса стабильным.",
      "Тяга за голову - тяни строго перед собой к груди.",
    ],
    easierId: "gym_seated_row_machine",
    saferId: "scapula_squeeze",
    contraFlags: ["protectShoulder", "noOverhead", "noValsalva", "noStraining"],
  },
  {
    id: "gym_overhead_db_press",
    title: "Жим гантелей сидя над головой",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Плечи (сила)",
    level: "athletic",
    defaultDurationMin: 12,
    params: { sets: "3 подхода", reps: "8-12 повторов", tempo: "2-1-2", rest: "90 с" },
    start: "Сидя со спинкой, гантели на уровне ушей, локти слегка выведены вперёд.",
    breathing: "Выдох на жиме вверх, спокойный вдох на опускании до линии подбородка.",
    mistakes: [
      "Переразгибание в пояснице - прижми корпус к спинке и подтяни пресс.",
      "Резкое сближение гантелей со стуком - веди их по ровной дуге.",
    ],
    easierId: "band_external_rotation",
    saferId: "scapula_squeeze",
    contraFlags: ["protectShoulder", "noOverhead", "noValsalva", "noStraining", "noHeavyAxial", "noAxialLoad"],
  },
  {
    id: "gym_bulgarian_split_squat",
    title: "Болгарский сплит-присед",
    venues: ["gym", "home", "mixed"],
    kind: "strength",
    category: "Ноги (сила)",
    level: "athletic",
    defaultDurationMin: 14,
    params: { sets: "3 подхода", reps: "8-10 на ногу", tempo: "3-1-1", rest: "90 с" },
    start: "Передняя стопа устойчиво на полу, подъём задней ноги на невысокой скамье, таз ровный.",
    breathing: "Вдох на опускании заднего колена, выдох на подъёме через переднюю стопу.",
    mistakes: [
      "Слишком узкая стойка - ставь стопы на ширине таза для устойчивости.",
      "Завал переднего колена внутрь - держи его над центром стопы.",
    ],
    easierId: "chair_squat_controlled",
    saferId: "gym_leg_extension_machine",
    contraFlags: ["protectShoulder", "noValsalva", "noStraining", "noDeepSquatDeadlift", "noHeavyAxial", "noAxialLoad", "noHyperextension"],
  },
  {
    id: "gym_face_pull",
    title: "Тяга каната к лицу (задняя дельта)",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Плечи и осанка",
    level: "athletic",
    defaultDurationMin: 10,
    params: { sets: "3 подхода", reps: "12-15 повторов", tempo: "2-1-2", rest: "60 с" },
    start: "Блок на уровне лба, мягкая стойка, корпус ровный, лопатки свободны.",
    breathing: "Выдох на тяге каната к вискам с разведением кистей, вдох при возврате.",
    mistakes: [
      "Рывок поясницей - возьми умеренный вес и зафиксируй рёбра.",
      "Подъём плеч к ушам - держи шею длинной.",
    ],
    easierId: "scapula_squeeze",
    saferId: "band_external_rotation",
    contraFlags: ["protectShoulder", "noStraining"],
  },
  {
    id: "gym_arms_superset",
    title: "Суперсет на руки (бицепс + трицепс в блоке)",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Руки (зал)",
    level: "athletic",
    defaultDurationMin: 12,
    params: { sets: "3 подхода", reps: "10-12 на каждое", tempo: "2-1-2", rest: "60 с" },
    start: "Локти прижаты к корпусу, стойка устойчивая, спина без раскачки.",
    breathing: "Ровный выдох на усилии каждого движения, спокойный вдох на возврате.",
    mistakes: [
      "Раскачка спиной - уменьши вес и фиксируй плечи.",
      "Недоразгибание в блоке на трицепс - сохраняй плавный контроль внизу.",
    ],
    easierId: "wall_pushup",
    saferId: "scapula_squeeze",
    contraFlags: ["protectShoulder", "noStraining", "noValsalva"],
  },
  {
    id: "home_pushup_full",
    title: "Отжимания от пола в полном корпусе",
    venues: ["home", "outdoor", "mixed"],
    kind: "strength",
    category: "Грудь и кор (дом)",
    level: "athletic",
    defaultDurationMin: 12,
    params: { sets: "3-4 подхода", reps: "8-15 повторов", tempo: "2-1-1", rest: "75 с" },
    start: "Ладони чуть шире плеч, тело в прямой линии от макушки до пяток, живот собран.",
    breathing: "Вдох при опускании груди к полу, ровный выдох на отталкивании.",
    mistakes: [
      "Провисание таза - напряги ягодицы и держи корпус цельным.",
      "Локти в стороны под 90 градусов - держи их ближе к 45 градусам.",
    ],
    easierId: "wall_pushup",
    saferId: "scapula_squeeze",
    contraFlags: ["protectShoulder", "noValsalva", "noStraining", "noHyperextension"],
  },
  {
    id: "home_pullup_or_inv_row",
    title: "Подтягивания или австралийская тяга",
    venues: ["home", "outdoor", "gym", "mixed"],
    kind: "strength",
    category: "Спина (сила)",
    level: "athletic",
    defaultDurationMin: 12,
    params: { sets: "3-4 подхода", reps: "6-12 повторов", tempo: "2-1-2", rest: "90 с" },
    start: "Надёжный турник или низкая перекладина, хват чуть шире плеч, плечи опущены.",
    breathing: "Выдох на подъёме груди к перекладине, вдох на плавном опускании.",
    mistakes: [
      "Рывки ногами - начинай движение со сведения и опускания лопаток.",
      "Запрокидывание подбородка - тянись к перекладине верхней частью груди.",
    ],
    easierId: "towel_row_standing",
    saferId: "scapula_squeeze",
    contraFlags: ["protectShoulder", "noOverhead", "noValsalva", "noStraining"],
  },
  {
    id: "home_pike_pushup",
    title: "Отжимания уголком (плечи)",
    venues: ["home", "outdoor", "mixed"],
    kind: "strength",
    category: "Плечи (дом)",
    level: "athletic",
    defaultDurationMin: 10,
    params: { sets: "3 подхода", reps: "6-10 повторов", tempo: "2-1-2", rest: "75 с" },
    start: "Таз поднят вверх, корпус и ноги образуют мягкий угол, ладони на ширине плеч.",
    breathing: "Вдох при опускании головы к линии перед ладонями, выдох на подъёме.",
    mistakes: [
      "Движение головой строго между ладонями - уводи макушку чуть вперёд.",
      "Чрезмерное скругление спины - слегка согни колени для ровного корпуса.",
    ],
    easierId: "wall_pushup",
    saferId: "scapula_squeeze",
    contraFlags: ["protectShoulder", "noOverhead", "noValsalva", "noStraining", "noHeadDown", "noHyperextension"],
  },
  {
    id: "home_bench_dips",
    title: "Обратные отжимания от скамьи или опоры",
    venues: ["home", "outdoor", "gym", "mixed"],
    kind: "strength",
    category: "Трицепс (дом)",
    level: "athletic",
    defaultDurationMin: 10,
    params: { sets: "3 подхода", reps: "10-12 повторов", tempo: "2-1-2", rest: "75 с" },
    start: "Ладони на краю устойчивой скамьи или стула, спина близко к опоре, плечи вниз.",
    breathing: "Вдох при плавном сгибании локтей, выдох на выпрямлении рук.",
    mistakes: [
      "Уход таза далеко от опоры - держи спину рядом со скамьёй.",
      "Слишком глубокий спуск - останавливайся, когда плечо параллельно полу.",
    ],
    easierId: "wall_pushup",
    saferId: "scapula_squeeze",
    contraFlags: ["protectShoulder", "noValsalva", "noStraining", "noHyperextension"],
  },
  // --- Athletic Shoulder-Safe Lower / Core / Cardio ---
  {
    id: "gym_leg_press",
    title: "Жим ногами в тренажёре",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Ноги (сила)",
    level: "athletic",
    defaultDurationMin: 14,
    params: { sets: "3-4 подхода", reps: "10-12 повторов", tempo: "3-1-1", rest: "90 с" },
    start: "Спина и таз плотно прижаты к спинке, стопы на середине платформы на ширине таза.",
    breathing: "Вдох на контролируемом сгибании ног, ровный выдох на жиме без задержки.",
    mistakes: [
      "Отрыв поясницы внизу - не опускай платформу ниже, чем позволяет гибкость таза.",
      "Полное выпрямление коленей в замок - оставляй колени слегка мягкими.",
    ],
    easierId: "gym_leg_extension_machine",
    saferId: "seated_leg_ext_iso",
    contraFlags: ["noValsalva", "noStraining", "noDeepSquatDeadlift", "noHeavyAxial", "noHyperextension"],
  },
  {
    id: "gym_leg_extension_machine",
    title: "Разгибание ног в тренажёре",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Квадрицепс (зал)",
    level: "athletic",
    defaultDurationMin: 12,
    params: { sets: "3 подхода", reps: "12-15 повторов", tempo: "2-1-2", rest: "60-75 с" },
    start: "Валик над подъёмом стопы, спина ровно прижата к спинке тренажёра.",
    breathing: "Выдох на подъёме голеней, спокойный вдох на плавном опускании.",
    mistakes: [
      "Резкий мах с инерцией - поднимай вес ровно с секундной паузой наверху.",
      "Переразгибание колена - работай в комфортной амплитуде без щелчков.",
    ],
    easierId: "seated_leg_ext_iso",
    saferId: "seated_leg_ext_iso",
    contraFlags: ["noValsalva", "noStraining", "noHyperextension"],
  },
  {
    id: "home_reverse_lunge",
    title: "Обратные выпады без веса",
    venues: ["home", "outdoor", "gym", "mixed"],
    kind: "strength",
    category: "Ноги (дом и зал)",
    level: "athletic",
    defaultDurationMin: 12,
    params: { sets: "3 подхода", reps: "10 на ногу", tempo: "2-1-1", rest: "75 с" },
    start: "Стопы на ширине таза, корпус ровный, руки спокойно на поясе или у груди.",
    breathing: "Вдох на шаге назад, выдох на подъёме через переднюю стопу.",
    mistakes: [
      "Удар задним коленом о пол - останавливайся в паре сантиметров от пола.",
      "Завал переднего колена внутрь - держи колено над стопой.",
    ],
    easierId: "chair_squat_controlled",
    saferId: "heel_raise_support",
    contraFlags: ["noDeepSquatDeadlift", "noValsalva", "noStraining", "noHeavyAxial", "noHyperextension"],
  },
  {
    id: "home_split_squat_bw",
    title: "Сплит-присед на месте без веса",
    venues: ["home", "outdoor", "gym", "mixed"],
    kind: "strength",
    category: "Ноги (устойчивость)",
    level: "athletic",
    defaultDurationMin: 12,
    params: { sets: "3 подхода", reps: "10-12 на ногу", tempo: "3-1-1", rest: "75 с" },
    start: "Длинный устойчивый шаг вперёд, обе стопы смотрят вперёд, корпус прямой.",
    breathing: "Вдох при плавном опускании вниз, выдох при возврате вверх.",
    mistakes: [
      "Наклон вперёд с округлением спины - держи грудь раскрытой.",
      "Слишком короткий шаг - расставь стопы так, чтобы переднее колено было комфортным.",
    ],
    easierId: "chair_squat_controlled",
    saferId: "seated_leg_ext_iso",
    contraFlags: ["noDeepSquatDeadlift", "noValsalva", "noStraining", "noHeavyAxial", "noHyperextension"],
  },
  {
    id: "core_deadbug_controlled",
    title: "Мёртвый жук под контролем",
    venues: ["home", "gym", "mixed"],
    kind: "strength",
    category: "Кор и стабилизация",
    level: "athletic",
    defaultDurationMin: 10,
    params: { sets: "3 подхода", reps: "8-10 на сторону", tempo: "3-1-2", rest: "60 с" },
    start: "Лёжа на спине, поясница мягко прижата к полу, колени над тазом под 90 градусов.",
    breathing: "Длинный выдох при плавном вытягивании ноги, спокойный вдох на возврате.",
    mistakes: [
      "Прогиб в пояснице - уменьши амплитуду ноги и держи контакт с ковриком.",
      "Спешка - медленный контроль даёт гораздо больше пользы для кора.",
    ],
    easierId: "breath_exhale_long",
    saferId: "seated_march_calm",
    contraFlags: ["noValsalva", "noStraining", "noAbdominalCompression"],
  },
  {
    id: "cardio_brisk_intervals",
    title: "Интервалы бодрой ходьбы 2+1 мин",
    venues: ["outdoor", "gym", "mixed"],
    kind: "cardio",
    category: "Кардио и выносливость",
    level: "athletic",
    defaultDurationMin: 24,
    params: { sets: "8 кругов", reps: "2 мин бодро / 1 мин спокойно", tempo: "уверенный шаг", rest: "в спокойном шаге" },
    start: "Разомнись 3 минуты обычным шагом, корпус прямой, плечи расслаблены.",
    breathing: "Ровное ритмичное дыхание, в бодрой фазе можно говорить короткими фразами.",
    mistakes: [
      "Срыв в бег на первых кругах - держи именно бодрый управляемый шаг.",
      "Пропуск заминки - заверши последние 3 минуты спокойной прогулкой.",
    ],
    easierId: "walk_calm_30",
    saferId: "walk_calm_20",
    contraFlags: ["noOverheating", "noImpact", "noStraining", "noValsalva"],
  },
];

const EXERCISE_IMAGE_MAP: Record<string, string> = {
  wall_pushup: "/visuals/ex-wall-pushup.webp",
  glute_bridge_gentle: "/visuals/ex-glute-bridge.webp",
  scapula_squeeze: "/visuals/ex-scapula-squeeze.webp",
  seated_leg_ext_iso: "/visuals/ex-seated-leg-ext.webp",
  band_external_rotation: "/visuals/ex-band-ext-rot.webp",
  walk_calm_20: "/visuals/workout-outdoor.webp",
  walk_calm_30: "/visuals/workout-outdoor.webp",
  walk_calm_40: "/visuals/workout-outdoor.webp",
  walk_cool_25: "/visuals/workout-outdoor.webp",
  walk_home_15: "/visuals/workout-home.webp",
  walk_treadmill_25: "/visuals/workout-gym.webp",
  breath_box_calm: "/visuals/workout-recovery.webp",
  breath_exhale_long: "/visuals/workout-recovery.webp",
  neck_shoulders_release: "/visuals/workout-recovery.webp",
  thoracic_open_wall: "/visuals/ex-scapula-squeeze.webp",
  mobility_ankle_hip: "/visuals/workout-home.webp",
  seated_cat_cow: "/visuals/workout-recovery.webp",
  towel_row_standing: "/visuals/ex-scapula-squeeze.webp",
  balance_single_leg_support: "/visuals/workout-home.webp",
  heel_raise_support: "/visuals/workout-home.webp",
  wall_angel_gentle: "/visuals/ex-scapula-squeeze.webp",
  seated_march_calm: "/visuals/workout-recovery.webp",
  band_side_step: "/visuals/workout-home.webp",
  side_lying_clamshell: "/visuals/ex-glute-bridge.webp",
  chair_squat_controlled: "/visuals/ex-seated-leg-ext.webp",
  incline_dumbbell_row: "/visuals/workout-gym.webp",
  gym_seated_row_machine: "/visuals/workout-gym.webp",
  gym_chest_press_machine: "/visuals/workout-gym.webp",
  gym_leg_curl_seated: "/visuals/workout-gym.webp",
  cool_calf_stretch: "/visuals/workout-recovery.webp",
  posture_chin_tuck: "/visuals/workout-recovery.webp",
  gym_goblet_squat: "/visuals/workout-gym.webp",
  gym_rdl_dumbbell: "/visuals/workout-gym.webp",
  gym_incline_db_press: "/visuals/workout-gym.webp",
  gym_lat_pulldown: "/visuals/workout-gym.webp",
  gym_overhead_db_press: "/visuals/workout-gym.webp",
  gym_bulgarian_split_squat: "/visuals/workout-gym.webp",
  gym_face_pull: "/visuals/ex-scapula-squeeze.webp",
  gym_arms_superset: "/visuals/workout-gym.webp",
  home_pushup_full: "/visuals/ex-wall-pushup.webp",
  home_pullup_or_inv_row: "/visuals/ex-scapula-squeeze.webp",
  home_pike_pushup: "/visuals/ex-wall-pushup.webp",
  home_bench_dips: "/visuals/workout-home.webp",
  gym_leg_press: "/visuals/workout-gym.webp",
  gym_leg_extension_machine: "/visuals/ex-seated-leg-ext.webp",
  home_reverse_lunge: "/visuals/workout-home.webp",
  home_split_squat_bw: "/visuals/workout-home.webp",
  core_deadbug_controlled: "/visuals/ex-glute-bridge.webp",
  cardio_brisk_intervals: "/visuals/workout-outdoor.webp",
};

for (const ex of EXERCISES) {
  if (!ex.image && EXERCISE_IMAGE_MAP[ex.id]) {
    ex.image = EXERCISE_IMAGE_MAP[ex.id];
  }
}

export function isExerciseSafe(ex: ExerciseItem, flags?: Partial<MedicalFlags> | null): boolean {
  if (!flags) return true;
  for (const cf of ex.contraFlags) {
    if (flags[cf]) return false;
  }
  return true;
}

export function filterSafeExercises(
  flags?: Partial<MedicalFlags> | null,
  venue: TrainingVenue = "mixed",
  kind?: WorkoutKind,
): ExerciseItem[] {
  return EXERCISES.filter((ex) => {
    if (venue !== "mixed" && !ex.venues.includes(venue)) return false;
    if (kind && ex.kind !== kind) return false;
    return isExerciseSafe(ex, flags);
  });
}

export function findExerciseById(id: string | null | undefined): ExerciseItem | undefined {
  if (!id) return undefined;
  return EXERCISES.find((e) => e.id === id);
}

export function findExerciseByTitle(title: string): ExerciseItem | undefined {
  const low = title.toLowerCase();
  return EXERCISES.find((e) => e.title.toLowerCase() === low || low.includes(e.title.toLowerCase().slice(0, 14)));
}

export function pickSafeReplacement(
  usedIds: Set<string>,
  flags?: Partial<MedicalFlags> | null,
  venue: TrainingVenue = "mixed",
  preferredKind?: WorkoutKind,
  preferAthletic = false,
): ExerciseItem {
  const sortPreferred = (list: ExerciseItem[]): ExerciseItem[] => {
    if (!preferAthletic) return list;
    return [...list].sort((a, b) => Number(b.level === "athletic") - Number(a.level === "athletic"));
  };
  const primary = sortPreferred(filterSafeExercises(flags, venue, preferredKind).filter((e) => !usedIds.has(e.id)));
  if (primary.length) return primary[0];
  const anyVenueKind = sortPreferred(filterSafeExercises(flags, "mixed", preferredKind).filter((e) => !usedIds.has(e.id)));
  if (anyVenueKind.length) return anyVenueKind[0];
  const anySafe = sortPreferred(filterSafeExercises(flags, venue).filter((e) => !usedIds.has(e.id)));
  if (anySafe.length) return anySafe[0];
  const fallback = sortPreferred(filterSafeExercises(flags, "mixed").filter((e) => !usedIds.has(e.id)));
  if (fallback.length) return fallback[0];
  return EXERCISES[0];
}
