import type { MedicalFlags } from "./medical-rules";
import type { TrainingVenue, WorkoutKind } from "./types";
import { getUiVisual, type UiVisualKey } from "./visuals";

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
  | "noDeepKneeLoad"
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
    venues: ["home", "mixed"],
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
    venues: ["home", "outdoor", "mixed"],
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
    venues: ["home", "outdoor", "mixed"],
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
    venues: ["home", "outdoor", "mixed"],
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
    venues: ["home", "mixed"],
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
    venues: ["home", "mixed"],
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
    contraFlags: ["noDeepSquatDeadlift", "noValsalva", "noStraining", "noHeavyAxial", "noDeepKneeLoad"],
  },
  {
    id: "incline_dumbbell_row",
    title: "Тяга гантели с опорой о скамью",
    venues: ["gym", "home", "mixed"],
    kind: "strength",
    category: "Спина",
    defaultDurationMin: 15,
    params: { sets: "3 подхода", reps: "10-12 на руку", tempo: "2-1-2", rest: "60 с" },
    start: "Опорное колено и ладонь ровно под тазом и плечом на устойчивой скамье, вторая стопа широко упирается в пол. Спина нейтральная от затылка до крестца, плечи опущены от ушей, кисть нейтральным хватом без излома.",
    breathing: "Веди гантель по дуге к тазу (не вверх к плечу), начиная движение с отведения лопатки назад, и на этом усилии делай ровный выдох без задержки дыхания. На плавном опускании (2 с) спокойно вдыхай, не теряя контроля лопатки.",
    mistakes: [
      "Скручивание плеча и грудной клетки вверх - держи оба плеча параллельно полу.",
      "Тяга бицепсом к груди - направляй локоть ближе к корпусу назад, к линии пояса.",
      "Округление поясницы или задирание головы - взгляд держи на пол в полуметре перед собой.",
    ],
    easierId: "towel_row_standing",
    saferId: "towel_row_standing",
    contraFlags: ["noHeavyAxial", "protectShoulder"],
  },
  {
    id: "gym_seated_row_machine",
    title: "Тяга блока сидя в тренажёре",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Спина (зал)",
    defaultDurationMin: 15,
    params: { sets: "3 подхода", reps: "10-12 повторов", tempo: "2-1-2", rest: "60-75 с" },
    start: "Настрой высоту сиденья так, чтобы рукоять шла к нижней части груди или к верху живота, стопы уверенно на платформе, колени чуть мягкие. Спина вертикальна (или грудь плотно на подушке), плечи опущены, хват ровный без перегиба запястий.",
    breathing: "Сначала мягко опусти и сведи лопатки, затем веди локти назад мимо рёбер: ровный выдох на усилии, без задержки дыхания (короткая пауза 1 с в пике). На возврате вдыхай и плавно отпускай вес, не округляя поясницу.",
    mistakes: [
      "Раскачивание поясницей для помощи весу - зафиксируй угол корпуса и чуть сбавь плитку.",
      "Подъём плеч к ушам - держи шею длинной и тяни лопатки назад и вниз.",
      "Недотяг локтями и работа кистями - веди движение от локтя, а кисти держи как крюки.",
    ],
    easierId: "towel_row_standing",
    saferId: "scapula_squeeze",
    contraFlags: ["protectShoulder"],
  },
  {
    id: "gym_chest_press_machine",
    title: "Жим от груди в тренажёре",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Грудь (зал)",
    defaultDurationMin: 15,
    params: { sets: "3 подхода", reps: "10-12 повторов", tempo: "2-1-2", rest: "60-75 с" },
    start: "Отрегулируй сиденье так, чтобы рукояти находились на уровне середины груди, стопы полностью стоят на полу. Затылок, лопатки и таз прижаты к спинке, лопатки сведены и опущены, запястья прямые над предплечьями.",
    breathing: "Выжимай рукояти вперёд по плавной дуге, оставляя локти чуть мягкими в конечной точке — ровный выдох на усилии, без задержки дыхания. На контролируемом возврате (2 с) вдыхай до лёгкого растяжения грудных, без рывка и провала плеч.",
    mistakes: [
      "Жёсткое выпрямление локтей в замок - останавливайся за пару сантиметров до полного разгибания.",
      "Отрыв лопаток и плеч от спинки в конце - держи верх спины прижатым к подушке.",
      "Слишком высокий локоть под 90 градусов - опусти сиденье чуть ниже, чтобы угол был около 45-60 градусов.",
    ],
    easierId: "wall_pushup",
    saferId: "wall_pushup",
    contraFlags: ["noHyperextension", "protectShoulder"],
  },
  {
    id: "gym_leg_curl_seated",
    title: "Сгибание ног сидя в тренажёре",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Задняя поверхность бедра",
    defaultDurationMin: 12,
    params: { sets: "2-3 подхода", reps: "12 повторов", tempo: "2-1-2", rest: "60 с" },
    start: "Выставь ось вращения тренажёра на уровне коленных суставов, спина и таз плотно прижаты к спинке. Верхний валик уверенно фиксирует бёдра выше коленей, нижний валик ложится на ахиллово сухожилие прямо над пятками.",
    breathing: "Плавно сгибай колени вниз и под сиденье — ровный выдох на усилии, без задержки дыхания (пауза 1 с в нижней точке). На спокойном возврате (2 с) вдыхай, не отпуская стопы резким рывком.",
    mistakes: [
      "Отрыв таза и поясницы от спинки - снизь вес и держись уверенно за боковые рукояти.",
      "Резкое разгибание до щелчка в колене - останавливай вес за миг до полного выпрямления.",
      "Смещение валика на середину икры - отрегулируй длину рычага так, чтобы он давил ровно над пяткой.",
    ],
    easierId: "seated_leg_ext_iso",
    saferId: "seated_leg_ext_iso",
    contraFlags: [],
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
    start: "Стопы чуть шире плеч, носки развёрнуты на 15-30 градусов, вся стопа плотно прижата к полу. Гантель вертикально прижата к груди обеими ладонями, локти направлены вниз, лопатки мягко собраны, спина ровная.",
    breathing: "Опускай таз вниз и слегка назад, разводя колени по линии носков (локти идут внутрь бёдер), на спокойном вдохе (3 с). После короткой паузы внизу мощно дави всей стопой вверх — ровный выдох на усилии, без задержки дыхания.",
    mistakes: [
      "Отрыв пяток от пола - слегка расширь стойку и перенеси вес на середину стопы.",
      "Завал коленей внутрь на подъёме - активно толкай колени наружу в направлении носков.",
      "Округление спины и падение груди вперёд - держи гантель плотно к себе, а взгляд прямо перед собой.",
    ],
    easierId: "chair_squat_controlled",
    saferId: "gym_leg_extension_machine",
    contraFlags: ["protectShoulder", "noStraining", "noDeepSquatDeadlift", "noHeavyAxial", "noAxialLoad", "noDeepKneeLoad"],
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
    start: "Стопы на ширине таза параллельно друг другу, колени чуть мягкие (около 15 градусов сгиба и фиксируются на весь подход). Гантели вдоль бёдер, запястья прямые, лопатки слегка собраны и опущены, взгляд в пол на 1,5-2 м вперёд.",
    breathing: "Плавно отводи таз строго назад, скользя гантелями вплотную вдоль бёдер и голеней до середины голени (вдох, 3 с). Как только таз перестал уходить назад, выпрямляйся за счёт ягодиц с ровным выдохом без переразгибания поясницы.",
    mistakes: [
      "Превращение тяги в присед - не опускай колени вперёд, движение идёт только в тазобедренном суставе.",
      "Округление поясницы внизу - остановись чуть выше, сохраняя идеально прямую спину.",
      "Уход гантелей далеко от ног - держи их буквально рядом с тканью штанов.",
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
    start: "Выставь спинку скамьи на 30 градусов, обе стопы жёстко стоят на полу, таз, лопатки и затылок прижаты к подушке. Лопатки сведены и опущены, гантели над верхней частью груди, запястья прямые ровно над предплечьями.",
    breathing: "Опускай гантели по контролируемой траектории с локтями под углом около 45 градусов к корпусу до линии верхней груди (вдох, 2 с). Выжимай вверх по лёгкой дуге без стука гантелей — ровный выдох на усилии, без задержки дыхания.",
    mistakes: [
      "Разведение локтей под 90 градусов - слегка поверни ладони и веди локти ближе к 45 градусам.",
      "Излишний угол скамьи 45-60 градусов - опусти на 30 градусов, чтобы работала именно верхняя часть груди.",
      "Отрыв таза или чрезмерный прогиб поясницы - плотно упри стопы и сохраняй ровный упор спины.",
    ],
    easierId: "gym_chest_press_machine",
    saferId: "wall_pushup",
    contraFlags: ["protectShoulder", "noHyperextension"],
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
    start: "Плотно зафиксируй бёдра под валиками, стопы ровно на полу. Хват чуть шире плеч, грудь слегка раскрыта, поясница нейтральна (лёгкий естественный наклон корпуса назад на 10-15 градусов).",
    breathing: "Сначала опусти плечи и сведи лопатки вниз, затем тяни гриф перед собой к верхней части груди — ровный выдох на усилии, без задержки дыхания (пауза 1 с). Плавно возвращай руки вверх на вдохе (2 с), сохраняя лёгкий контроль плечевого пояса.",
    mistakes: [
      "Сильное отклонение корпуса назад рывком - держи угол корпуса стабильным весь подход.",
      "Тяга за голову - всегда тяни перед собой к ключицам и верхней части груди.",
      "Подъём плеч к ушам вверху - не повисай расслабленно, оставляй лопатки слегка активными.",
    ],
    easierId: "gym_seated_row_machine",
    saferId: "scapula_squeeze",
    contraFlags: ["protectShoulder", "noOverhead"],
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
    start: "Поставь спинку скамьи почти вертикально (75-85 градусов), стопы устойчиво на полу, таз, спина и голова на опоре. Гантели на уровне ушей или скул, локти выведены чуть вперёд на 20-30 градусов (плоскость лопатки), запястья прямые.",
    breathing: "Выжимай гантели вертикально вверх без переразгибания поясницы и без удара друг о друга — ровный выдох на усилии, без задержки дыхания. Плавно опускай на вдохе (2 с) до линии подбородка, сохраняя плечи опущенными от ушей.",
    mistakes: [
      "Прогиб в пояснице вместо работы плеч - прижми рёбра вниз и напряги пресс.",
      "Локти строго в стороны по одной линии с головой - слегка выведи их вперёд для комфорта сустава.",
      "Укороченная амплитуда или рывки снизу - контролируй остановку на уровне подбородка.",
    ],
    easierId: "band_external_rotation",
    saferId: "scapula_squeeze",
    contraFlags: ["protectShoulder", "noOverhead", "noHeavyAxial", "noAxialLoad"],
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
    start: "Встань перед невысокой скамьёй, передняя стопа полностью на полу на устойчивом шаге, подъём задней ноги спокойно лежит на краю скамьи. Стопы на ширине таза (не на одной линии), корпус ровный или с лёгким наклоном 10-15 градусов, гантели свободно вдоль корпуса.",
    breathing: "Плавно опускай заднее колено к полу (вдох, 3 с), сохраняя переднее колено над центром стопы. Выжимайся вверх через всю переднюю стопу на ровном выдохе, не отталкиваясь задней ногой.",
    mistakes: [
      "Слишком узкая стойка «по канату» - расставь стопы на ширину таза для надёжного баланса.",
      "Завал переднего колена внутрь - держи колено строго по направлению носка.",
      "Удар задним коленом о пол или работа с инерцией - останавливайся в паре сантиметров от пола.",
    ],
    easierId: "chair_squat_controlled",
    saferId: "gym_leg_extension_machine",
    contraFlags: ["protectShoulder", "noStraining", "noDeepSquatDeadlift", "noHeavyAxial", "noAxialLoad", "noHyperextension", "noDeepKneeLoad"],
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
    start: "Закрепи канат на уровне лба или чуть выше, возьмись нейтральным хватом (большие пальцы смотрят назад). Отойди на шаг в устойчивую стойку (одна стопа чуть впереди), корпус прямой, рёбра собраны.",
    breathing: "Тяни канат к линии висков и лба, одновременно разводя кисти в стороны и слегка наружу (вращение плеч) — ровный выдох на усилии, без задержки дыхания (пауза 1 с). Плавно возвращай руки вперёд на вдохе, не теряя осанки.",
    mistakes: [
      "Рывок поясницей и наклон назад - снизь вес на плитке и держи корпус неподвижным.",
      "Подъём плеч к ушам - держи шею длинной и веди локти назад на уровне плеч.",
      "Тяга к шее или груди - направляй канат именно к линии лба и висков.",
    ],
    easierId: "scapula_squeeze",
    saferId: "band_external_rotation",
    contraFlags: ["protectShoulder"],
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
    start: "Поставь рукоять или канат для нижнего и верхнего блока, стойка устойчивая (стопы на ширине таза), колени мягкие. Плечи опущены, грудь раскрыта, локти зафиксированы у боков корпуса.",
    breathing: "Сначала выполни сгибание на бицепс, затем без паузы разгибание на трицепс; ровный выдох на усилии, без задержки дыхания, на контролируемом возврате (2 с) спокойный вдох без раскачки спиной.",
    mistakes: [
      "Раскачка корпусом на последних повторах - уменьши вес и зафиксируй пресс.",
      "Гуляющие локти вперёд-назад - держи плечевую кость неподвижной у рёбер.",
      "Неполный контроль возврата веса - не бросай трос в исходную точку.",
    ],
    easierId: "wall_pushup",
    saferId: "scapula_squeeze",
    contraFlags: ["protectShoulder"],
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
    start: "Плотно прижми затылок, лопатки и поясницу к наклонной спинке, стопы поставь ровно на середину платформы на ширине таза (носки слегка врозь). Колени направлены по линии стоп, руки уверенно держат боковые рукояти.",
    breathing: "Медленно опускай платформу (вдох, 3 с) только до угла около 90 градусов в коленях, не отрывая крестец от сиденья. Плавно выжимай платформу всей стопой с ровным выдохом, не выключая колени в замок.",
    mistakes: [
      "Отрыв поясницы и таза от подушки внизу - уменьши глубину спуска до комфортного контроля.",
      "Жёсткое выпрямление коленей в замок - оставляй их слегка мягкими в верхней точке.",
      "Сведение коленей внутрь или отрыв пяток - ставь стопу выше и шире на платформе.",
    ],
    easierId: "gym_leg_extension_machine",
    saferId: "seated_leg_ext_iso",
    contraFlags: ["noValsalva", "noStraining", "noDeepSquatDeadlift", "noHeavyAxial", "noHyperextension", "noDeepKneeLoad"],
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
    start: "Выставь спинку так, чтобы подколенный сгиб плотно лежал у края сиденья, а ось шарнира совпадала с коленом. Нижний валик ложится на переднюю поверхность голени прямо над подъёмом стопы, руки держат боковые рукояти.",
    breathing: "Плавно разгибай колени вперёд и вверх до почти прямой линии (без жёсткого переразгибания) — ровный выдох на усилии, без задержки дыхания и пауза 1 с вверху. Контролируемо опускай вес на вдохе (2 с).",
    mistakes: [
      "Махи с инерцией и отрыв таза от сиденья - снизь вес и держи темп 2-1-2.",
      "Рывок с переразгибанием колена в замок - работай в комфортной амплитуде без щелчков.",
      "Слишком низкая или высокая посадка валика - он не должен давить на стопу или середину голени.",
    ],
    easierId: "seated_leg_ext_iso",
    saferId: "seated_leg_ext_iso",
    contraFlags: ["noHyperextension"],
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
    contraFlags: ["noDeepSquatDeadlift", "noValsalva", "noStraining", "noHeavyAxial", "noHyperextension", "noDeepKneeLoad"],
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
    contraFlags: ["noDeepSquatDeadlift", "noValsalva", "noStraining", "noHeavyAxial", "noHyperextension", "noDeepKneeLoad"],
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
  // --- Expanded Basic Gym Strength Catalog (+18, total 32 dedicated gym strength exercises) ---
  {
    id: "gym_barbell_squat",
    title: "Присед со штангой на плечах",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Ноги (база)",
    level: "athletic",
    defaultDurationMin: 16,
    params: { sets: "3-4 подхода", reps: "6-10 повторов", tempo: "3-1-1", rest: "120 с" },
    start: "Стопы чуть шире плеч, носки развёрнуты на 15-30 градусов, центр тяжести над серединой стопы. Гриф лежит на плотной части трапеций (не на шее), лопатки сведены, локти слегка отведены вниз и назад, взгляд горизонтально вперёд.",
    breathing: "Сделай спокойный вдох перед началом движения, затем плавно приседай (3 с) с ровной спиной, одновременно сгибая таз и колени до параллели бёдер. Выжимайся вверх через всю стопу на уверенном выдохе.",
    mistakes: [
      "Отрыв пяток и завал корпуса вперёд - держи вес по всей стопе и проверь подвижность голеностопа.",
      "Сведение коленей внутрь - активно раскрывай колени по линии носков.",
      "Подкручивание таза и округление поясницы внизу - не уходи глубже точки уверенного контроля спины.",
    ],
    easierId: "gym_goblet_squat",
    saferId: "gym_leg_press",
    contraFlags: ["protectShoulder", "noValsalva", "noStraining", "noDeepSquatDeadlift", "noHeavyAxial", "noAxialLoad", "noDeepKneeLoad"],
  },
  {
    id: "gym_hip_thrust",
    title: "Ягодичный мост со штангой или в тренажёре",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Ягодицы (сила)",
    level: "athletic",
    defaultDurationMin: 14,
    params: { sets: "3-4 подхода", reps: "8-12 повторов", tempo: "2-1-2", rest: "90 с" },
    start: "Нижний край лопаток устойчиво опирается о край скамьи, стопы полностью стоят на полу на ширине таза. Штанга с мягкой накладкой лежит ровно в тазобедренной складке, обе кисти спокойно страхуют гриф.",
    breathing: "Толкай таз вертикально вверх до прямой линии колени-таз-плечи (голени вертикальны под 90 градусов) — ровный выдох на усилии, без задержки дыхания, фиксируя ягодицы на 1 с. Плавно опускай таз вниз на вдохе (2 с), взгляд держи чуть вперёд.",
    mistakes: [
      "Переразгибание в пояснице в верхней точке - держи рёбра опущенными и подкручивай таз.",
      "Слишком близкая или далёкая постановка стоп - голень должна быть строго вертикальной наверху.",
      "Запрокидывание головы назад - сохраняй подбородок слегка направленным к груди.",
    ],
    easierId: "glute_bridge_gentle",
    saferId: "glute_bridge_gentle",
    contraFlags: ["noStraining", "noAbdominalCompression"],
  },
  {
    id: "gym_leg_curl_lying",
    title: "Сгибание ног лёжа в тренажёре",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Задняя поверхность бедра",
    level: "athletic",
    defaultDurationMin: 12,
    params: { sets: "3 подхода", reps: "10-12 повторов", tempo: "2-1-2", rest: "60-75 с" },
    start: "Ляг на живот так, чтобы колени выходили чуть за нижний край скамьи, а нижний валик лежал над пятками (выше ахилла). Таз, живот и грудь плотно лежат на подушке, шея нейтральная, кисти спокойно держат рукояти.",
    breathing: "Сгибай обе ноги вверх к ягодицам — ровный выдох на усилии, без задержки дыхания (пауза 1 с в верхней точке), не отрывая таз от скамьи. Плавно возвращай голени вниз на вдохе (2 с), не бросая вес.",
    mistakes: [
      "Отрыв таза от скамьи и прогиб поясницы - сбавь вес и активно прижимай бёдра к подушке.",
      "Слишком быстрое опускание с ударом плитками - контролируй всю негативную фазу.",
      "Перенапряжение шеи - смотри спокойно вниз и чуть вперёд перед краем скамьи.",
    ],
    easierId: "gym_leg_curl_seated",
    saferId: "gym_leg_curl_seated",
    contraFlags: ["noAbdominalCompression"],
  },
  {
    id: "gym_calf_raise_machine",
    title: "Подъём на носки в тренажёре",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Икры (зал)",
    level: "athletic",
    defaultDurationMin: 10,
    params: { sets: "3-4 подхода", reps: "12-15 повторов", tempo: "2-1-2", rest: "60 с" },
    start: "Поставь переднюю треть обеих стоп (подушечки под пальцами) на край платформы, пятки свободно опущены ниже уровня опоры. Плечевые упоры плотно лежат на трапециях, спина и ноги вытянуты в ровную вертикаль, колени почти прямые (без жёсткого замка).",
    breathing: "Медленно поднимись максимально высоко на носки через основание большого пальца — ровный выдох на усилии, без задержки дыхания (пауза 1 с). Плавно опусти пятки до комфортного натяжения икр (вдох, пауза 1 с), полностью гася инерцию.",
    mistakes: [
      "Пружинящие отскоки внизу - всегда делай секундную паузу в нижней и верхней точке.",
      "Сгибание коленей на подъёме - держи ноги выпрямленными, чтобы работали именно икроножные мышцы.",
      "Завал стоп на внешний край - дави равномерно через основание большого пальца.",
    ],
    easierId: "heel_raise_support",
    saferId: "heel_raise_support",
    contraFlags: ["noHeavyAxial"],
  },
  {
    id: "gym_barbell_bench_press",
    title: "Жим штанги лёжа",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Грудь (база)",
    level: "athletic",
    defaultDurationMin: 15,
    params: { sets: "3-4 подхода", reps: "6-10 повторов", tempo: "3-1-1", rest: "120 с" },
    start: "Лёжа на горизонтальной скамье, глаза под грифом, обе стопы устойчиво упираются в пол. Лопатки сведены и опущены к тазу (естественный умеренный прогиб поясницы), хват чуть шире плеч, запястья прямые ровно над предплечьями.",
    breathing: "Сними гриф и опускай его к нижней части груди под контролем (вдох, 3 с), локти под углом около 45-60 градусов к корпусу. После короткой паузы без отскока выжимай вверх и чуть назад к линии плеч с ровным выдохом.",
    mistakes: [
      "Локти разведены строго под 90 градусов - держи их ближе к 45-60 градусам для защиты плеч.",
      "Отрыв таза от скамьи или болтанка ногами - сохраняй жёсткий контакт таза, лопаток и стоп.",
      "Отскок грифа от груди - контролируй нижнюю точку спокойной паузой.",
    ],
    easierId: "gym_incline_db_press",
    saferId: "gym_chest_press_machine",
    contraFlags: ["protectShoulder", "noValsalva", "noStraining", "noHyperextension"],
  },
  {
    id: "gym_pec_deck_fly",
    title: "Сведение рук в тренажёре «бабочка»",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Грудь (изоляция)",
    level: "athletic",
    defaultDurationMin: 10,
    params: { sets: "3 подхода", reps: "12-15 повторов", tempo: "2-1-2", rest: "60 с" },
    start: "Настрой сиденье так, чтобы рукояти находились на уровне середины груди, стопы полностью стоят на полу. Затылок, лопатки и таз прижаты к спинке, плечи опущены, локти мягко согнуты и фиксируют один угол на весь подход.",
    breathing: "Своди руки перед собой по широкой дуге, будто обнимаешь дерево — ровный выдох на усилии, без задержки дыхания (пауза 1 с в точке сближения). На спокойном вдохе (2 с) разводи руки обратно только до линии плеч.",
    mistakes: [
      "Чрезмерный отвод рук далеко за линию спины - останавливайся, когда плечо параллельно груди.",
      "Разгибание и сгибание локтей как в жиме - угол в локте остаётся постоянным.",
      "Подъём плеч к ушам - держи шею длинной и лопатки опущенными.",
    ],
    easierId: "gym_chest_press_machine",
    saferId: "wall_pushup",
    contraFlags: ["protectShoulder", "noHyperextension"],
  },
  {
    id: "gym_dips_machine",
    title: "Отжимания на брусьях или в гравитроне",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Грудь и трицепс",
    level: "athletic",
    defaultDurationMin: 12,
    params: { sets: "3 подхода", reps: "8-12 повторов", tempo: "2-1-2", rest: "90 с" },
    start: "Встань или обопрись коленями на платформу гравитрона, ладони на параллельных брусьях чуть шире плеч. Уверенно оттолкнись плечами вниз от ушей, слегка наклони корпус вперёд для акцента на грудь.",
    breathing: "Плавно опускайся вниз (вдох, 2 с) до положения, когда плечевая кость параллельна полу, локти уходят назад под углом около 45 градусов. Выжимайся вверх на ровном выдохе без провала в плечах.",
    mistakes: [
      "Проваливание шеи в плечи - держи лопатки опущенными на протяжении всего подхода.",
      "Слишком глубокий спуск ниже комфортной линии плеча - останавливайся на параллели.",
      "Рывки ногами или резкое разгибание локтей вверху - работай плавно и под контролем.",
    ],
    easierId: "home_bench_dips",
    saferId: "gym_chest_press_machine",
    contraFlags: ["protectShoulder", "noValsalva", "noStraining", "noHyperextension"],
  },
  {
    id: "gym_chest_supported_row",
    title: "Тяга в рычажном тренажёре с упором груди",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Спина (зал)",
    level: "athletic",
    defaultDurationMin: 14,
    params: { sets: "3-4 подхода", reps: "10-12 повторов", tempo: "2-1-2", rest: "75 с" },
    start: "Выставь высоту сиденья так, чтобы верхний край подушки приходился ровно под ключицы, стопы прочно на платформе. Грудь и рёбра плотно лежат на упоре, руки вытянуты к рукоятям без округления поясницы, шея в линию со спиной.",
    breathing: "Начни движение с мягкого сведения лопаток, затем веди локти назад к линии корпуса — ровный выдох на усилии, без задержки дыхания (пауза 1 с). Плавно возвращай руки вперёд на вдохе (2 с), не отрывая грудь от подушки.",
    mistakes: [
      "Отрыв груди от упора для помощи поясницей - снизь вес и сохраняй постоянный контакт с подушкой.",
      "Подъём плеч к ушам - держи лопатки опущенными вниз.",
      "Короткая суетливая амплитуда - контролируй растяжение вперёд и чёткое сведение назад.",
    ],
    easierId: "gym_seated_row_machine",
    saferId: "scapula_squeeze",
    contraFlags: ["protectShoulder"],
  },
  {
    id: "gym_assisted_pullup",
    title: "Подтягивания в гравитроне",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Спина (база)",
    level: "athletic",
    defaultDurationMin: 14,
    params: { sets: "3-4 подхода", reps: "8-12 повторов", tempo: "2-1-2", rest: "90 с" },
    start: "Подбери противовес в гравитроне, чтобы уверенно делать 8-12 чистых повторов. Колени или стопы ровно на платформе, хват чуть шире плеч, корпус собран и чуть вытянут грудью вверх.",
    breathing: "Сначала опусти плечи и сведи лопатки вниз, затем подтягивай верх груди к рукоятям — ровный выдох на усилии, без задержки дыхания (пауза 1 с вверху). Плавно опускайся вниз на вдохе (2 с), не повисая без контроля на суставах.",
    mistakes: [
      "Полное расслабление и вис на связках внизу - оставляй плечи чуть активными.",
      "Выдвижение подбородка вперёд вместо подъёма груди - тянись именно грудной клеткой к перекладине.",
      "Раскачка тазом - держи пресс умеренно напряжённым и ровным.",
    ],
    easierId: "gym_lat_pulldown",
    saferId: "scapula_squeeze",
    contraFlags: ["protectShoulder", "noOverhead"],
  },
  {
    id: "gym_back_extension",
    title: "Гиперэкстензия для спины и ягодиц",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Спина и ягодицы",
    level: "athletic",
    defaultDurationMin: 10,
    params: { sets: "3 подхода", reps: "12-15 повторов", tempo: "2-1-2", rest: "60 с" },
    start: "Настрой валик тренажёра чуть ниже тазобедренной складки, чтобы таз свободно сгибался, голени и пятки плотно упираются в задний фиксатор. Спина идеально ровная, руки скрещены на груди, подбородок слегка опущен.",
    breathing: "Плавно опускай ровный корпус вниз на вдохе (2 с) только до лёгкого натяжения задней поверхности бедра. Поднимайся вверх за счёт сжатия ягодиц — ровный выдох на усилии, без задержки дыхания, строго до прямой линии тела.",
    mistakes: [
      "Переразгибание поясницы вверх «лодочкой» - останавливайся на прямой линии от пяток до затылка.",
      "Округление спины внизу - двигайся только в тазобедренном суставе.",
      "Слишком быстрые рывки с инерцией - держи плавный темп 2-1-2.",
    ],
    easierId: "glute_bridge_gentle",
    saferId: "glute_bridge_gentle",
    contraFlags: ["noHeadDown", "noAbdominalCompression", "noHyperextension"],
  },
  {
    id: "gym_lateral_raise",
    title: "Махи гантелями в стороны",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Плечи (средняя дельта)",
    level: "athletic",
    defaultDurationMin: 10,
    params: { sets: "3 подхода", reps: "12-15 повторов", tempo: "2-1-2", rest: "60 с" },
    start: "Стопы на ширине таза, колени чуть мягкие, корпус наклонён вперёд на 5-10 градусов. Гантели у боков бёдер, локти слегка согнуты, шея длинная и плечи свободно опущены.",
    breathing: "Поднимай гантели в стороны и слегка вперёд (в плоскости лопатки, примерно на 30 градусов от боковой линии) до уровня плеч — ровный выдох на усилии, без задержки дыхания. Плавно опускай вниз на вдохе (2 с), не роняя руки.",
    mistakes: [
      "Раскачка корпусом и рывок поясницей - возьми вес поменьше и зафиксируй пресс.",
      "Подъём выше уровня плеч и зажим шеи - останавливай локти ровно на линии плеч.",
      "Сильный разворот мизинца вверх с болью в плече - держи кисти нейтрально или чуть ниже линии локтя.",
    ],
    easierId: "band_external_rotation",
    saferId: "scapula_squeeze",
    contraFlags: ["protectShoulder"],
  },
  {
    id: "gym_rear_delt_fly",
    title: "Обратные разведения в «бабочке»",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Плечи (задняя дельта)",
    level: "athletic",
    defaultDurationMin: 10,
    params: { sets: "3 подхода", reps: "12-15 повторов", tempo: "2-1-2", rest: "60 с" },
    start: "Сядь лицом к спинке тренажёра, отрегулируй сиденье так, чтобы рукояти находились на уровне плеч. Грудь плотно прижата к подушке, стопы устойчиво на полу, локти чуть мягкие, хват нейтральный или прямой.",
    breathing: "Плавно разводи руки в стороны и назад до линии спины — ровный выдох на усилии, без задержки дыхания (пауза 1 с), чувствуя заднюю поверхность плеч. Контролируемо возвращай рукояти вперёд на вдохе (2 с) без удара плитками.",
    mistakes: [
      "Подъём плеч к ушам - держи шею длинной и лопатки опущенными.",
      "Рывок весом за счёт разгибания поясницы - не отрывай грудь от подушки.",
      "Чрезмерное сведение лопаток вместо работы задней дельты - начинай движение именно отведением локтей.",
    ],
    easierId: "gym_face_pull",
    saferId: "scapula_squeeze",
    contraFlags: ["protectShoulder"],
  },
  {
    id: "gym_biceps_curl",
    title: "Сгибание рук с гантелями на бицепс",
    venues: ["gym", "home", "mixed"],
    kind: "strength",
    category: "Руки (бицепс)",
    level: "athletic",
    defaultDurationMin: 10,
    params: { sets: "3 подхода", reps: "10-12 повторов", tempo: "2-1-2", rest: "60 с" },
    start: "Встань ровно, стопы на ширине таза, колени мягкие, лопатки спокойно собраны и опущены. Гантели в опущенных руках ладонями вперёд, локти прижаты к бокам корпуса, запястья ровные.",
    breathing: "Плавно сгибай руки к плечам — ровный выдох на усилии, без задержки дыхания (пауза 1 с вверху), не уводя локти вперёд. Контролируемо опускай гантели почти до прямых рук на вдохе (2 с), сохраняя напряжение.",
    mistakes: [
      "Раскачка поясницей на подъёме - прижмись мысленно спиной к стене и сбавь вес.",
      "Уход локтей далеко вперёд - держи плечевую кость почти вертикально у боков.",
      "Подворот запястий к себе - сохраняй кисть прямой в продолжение предплечья.",
    ],
    easierId: "gym_hammer_curl",
    saferId: "scapula_squeeze",
    contraFlags: ["protectShoulder"],
  },
  {
    id: "gym_hammer_curl",
    title: "Молотковые сгибания с гантелями",
    venues: ["gym", "home", "mixed"],
    kind: "strength",
    category: "Руки (бицепс и предплечья)",
    level: "athletic",
    defaultDurationMin: 10,
    params: { sets: "3 подхода", reps: "10-12 повторов", tempo: "2-1-2", rest: "60 с" },
    start: "Встань ровно, стопы на ширине таза, лопатки мягко собраны, пресс умеренно подтянут. Гантели нейтральным хватом (ладони обращены друг к другу), локти зафиксированы у боков корпуса, кисти прямые.",
    breathing: "Плавно поднимай гантели вверх вдоль нейтральной оси предплечья — ровный выдох на усилии, без задержки дыхания (пауза 1 с вверху). Опускай медленно на вдохе (2 с), сохраняя контроль до почти полного разгибания.",
    mistakes: [
      "Сгибание кистей вверх или в стороны - держи запястье жёстким и ровным.",
      "Рывки плечами и поясницей - уменьши вес и зафиксируй корпус.",
      "Ускорение вниз - именно медленная негативная фаза даёт силу рукам и предплечьям.",
    ],
    easierId: "gym_biceps_curl",
    saferId: "scapula_squeeze",
    contraFlags: ["protectShoulder"],
  },
  {
    id: "gym_triceps_rope_pushdown",
    title: "Разгибание рук на трицепс в блоке с канатом",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Руки (трицепс)",
    level: "athletic",
    defaultDurationMin: 10,
    params: { sets: "3 подхода", reps: "12-15 повторов", tempo: "2-1-2", rest: "60 с" },
    start: "Закрепи канат на верхнем блоке, встань близко к тросу, стопы на ширине таза (или одна чуть впереди). Корпус слегка наклонён вперёд на 10-15 градусов, грудь раскрыта, плечи опущены, локти плотно прижаты к бокам рёбер.",
    breathing: "Разгибай предплечья вниз до полного выпрямления, в самом низу плавно разводя концы каната в стороны — ровный выдох на усилии, без задержки дыхания (пауза 1 с). Медленно возвращай руки до угла 90 градусов на вдохе (2 с), не давая локтям уезжать вперёд.",
    mistakes: [
      "Гуляющие локти вперёд-назад - держи их как шарниры строго у рёбер.",
      "Навал весом тела сверху вниз - работай только за счёт разгибания в локтевом суставе.",
      "Подъём плеч и округление верха спины - сохраняй грудь открытой и лопатки внизу.",
    ],
    easierId: "wall_pushup",
    saferId: "scapula_squeeze",
    contraFlags: ["protectShoulder"],
  },
  {
    id: "gym_cable_crunch",
    title: "Скручивания на пресс в верхнем блоке",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Пресс (зал)",
    level: "athletic",
    defaultDurationMin: 10,
    params: { sets: "3 подхода", reps: "12-15 повторов", tempo: "2-1-2", rest: "60 с" },
    start: "Встань на колени (лучше на мягкий коврик) на шаг от верхнего блока, таз строго над коленями. Канат зафиксируй кистями по бокам у висков, не тяни за голову или шею.",
    breathing: "Плавно скручивай верхнюю часть спины, подтягивая нижние рёбра к тазу, с полным выдохом (пауза 1 с внизу). На вдохе (2 с) медленно возвращайся в нейтральное положение, удерживая таз неподвижным.",
    mistakes: [
      "Посадка таза назад к пяткам - работай именно сгибанием позвоночника, а не тазобедренного сустава.",
      "Тяга каната силой рук и плеч - руки лишь жёстко фиксируют верёвку у висков.",
      "Резкое падение вверх без контроля - сохраняй напряжение пресса в верхней точке.",
    ],
    easierId: "core_deadbug_controlled",
    saferId: "core_deadbug_controlled",
    contraFlags: ["protectShoulder", "noValsalva", "noStraining", "noAbdominalCompression", "noHeadDown"],
  },
  {
    id: "gym_pallof_press",
    title: "Жим Паллофа с блоком",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Кор (стабильность)",
    level: "athletic",
    defaultDurationMin: 10,
    params: { sets: "3 подхода", reps: "10-12 на сторону", tempo: "2-2-2", rest: "45-60 с" },
    start: "Установи рукоять блока на уровне середины груди и встань боком на таком расстоянии, чтобы трос был слегка натянут. Стопы на ширине плеч, колени чуть мягкие, таз и плечи смотрят строго вперёд, рукоять обеими руками прижата к груди.",
    breathing: "Плавно выпрямляй руки строго вперёд перед центром груди — ровный выдох на усилии, без задержки дыхания, удерживай паузу 2 секунды, не позволяя тросу развернуть корпус вбок. Контролируемо возвращай руки к груди на вдохе.",
    mistakes: [
      "Поворот плеч или таза в сторону блока - держи оба плеча строго в одной плоскости.",
      "Смещение рук вбок вместо прямой линии по центру - жми строго перед грудиной.",
      "Слишком тяжёлый вес - уменьши плитку, чтобы сохранять безупречную устойчивость кора.",
    ],
    easierId: "core_deadbug_controlled",
    saferId: "core_deadbug_controlled",
    contraFlags: ["noAbdominalCompression"],
  },
  {
    id: "gym_captains_chair_knee_raise",
    title: "Подъём коленей в упоре на локтях",
    venues: ["gym", "mixed"],
    kind: "strength",
    category: "Пресс (зал)",
    level: "athletic",
    defaultDurationMin: 10,
    params: { sets: "3 подхода", reps: "10-15 повторов", tempo: "2-1-2", rest: "60 с" },
    start: "Плотно упрись предплечьями в подушки, ладони уверенно держат рукояти, поясница и крестец прижаты к вертикальной спинке. Оттолкнись предплечьями вверх, чтобы плечи не ползли к ушам, шея длинная.",
    breathing: "На ровном выдохе плавно подтягивай колени к груди, в верхней точке слегка подкручивая таз вверх (работает пресс, не только сгибатели бедра). На вдохе (2 с) медленно опускай ноги до полной остановки внизу.",
    mistakes: [
      "Раскачка ногами по инерции - делай чёткую паузу в нижней точке перед следующим повтором.",
      "Проваливание шеи в плечи - всё время активно отталкивайся предплечьями вверх.",
      "Прогиб в пояснице и отрыв спины от опоры - держи поясницу прижатой к спинке.",
    ],
    easierId: "core_deadbug_controlled",
    saferId: "core_deadbug_controlled",
    contraFlags: ["protectShoulder", "noValsalva", "noStraining", "noAbdominalCompression"],
  },
  // --- Martial Arts / Karate Conditioning & Mobility ---
  {
    id: "ma_hip_mobility_90_90",
    title: "Перекаты таза 90/90 для стоек и ударов",
    venues: ["home", "gym", "outdoor", "mixed"],
    kind: "mobility",
    category: "Мобильность таза",
    defaultDurationMin: 10,
    params: { sets: "2-3 подхода", reps: "8-10 на сторону", tempo: "плавно 3-1-3", rest: "30 с" },
    start: "Сядь на коврик, обе ноги согнуты в коленях примерно под 90 градусов: передняя голень параллельно краю коврика, задняя уведена в сторону. Макушка тянется вверх, корпус ровный, при необходимости слегка опирайся пальцами о пол позади себя.",
    breathing: "На спокойном вдохе раскрой колени вверх и плавно перекати оба тазобедренных сустава на противоположную сторону, на ровном выдохе мягко опусти колени вниз и слегка подай грудь вперёд без округления поясницы.",
    mistakes: [
      "Рывок корпусом и сильное округление поясницы - помоги себе лёгкой опорой рук сзади.",
      "Острая боль с внутренней или внешней стороны колена - уменьши угол и подложи сложенный плед под таз.",
      "Задержка дыхания в крайней точке - дыши ровно, чтобы суставы спокойно расслаблялись.",
    ],
    easierId: "mobility_ankle_hip",
    saferId: "mobility_ankle_hip",
    contraFlags: ["noEndRangeStretch"],
  },
  {
    id: "ma_cossack_shift_controlled",
    title: "Боковые переносы веса в стойке",
    venues: ["home", "gym", "outdoor", "mixed"],
    kind: "mobility",
    category: "Стойки и таз",
    defaultDurationMin: 10,
    params: { sets: "2-3 подхода", reps: "8-10 на сторону", tempo: "3-1-3", rest: "45 с" },
    start: "Встань широко, носки развёрнуты примерно на 30 градусов, обе стопы полностью прижаты к полу. Корпус прямой, руки спокойно перед грудью для баланса, взгляд вперёд.",
    breathing: "Плавно смещай таз в сторону и вниз к рабочей ноге (вдох, 3 с), сохраняя её пятку прижатой и прямую противоположную ногу натянутой без рывка. На ровном выдохе уверенно вернись через центр на вторую сторону.",
    mistakes: [
      "Отрыв пятки опорной ноги - опускайся не так глубоко и следи за полной опорой стопы.",
      "Завал колена внутрь относительно стопы - направляй колено строго по линии носка.",
      "Глубокий наклон груди вперёд - держи корпус собранным, работай в комфортной средней амплитуде.",
    ],
    easierId: "mobility_ankle_hip",
    saferId: "balance_single_leg_support",
    contraFlags: ["noDeepSquatDeadlift", "noHyperextension", "noStraining", "noDeepKneeLoad"],
  },
  {
    id: "ma_single_leg_rdl_reach",
    title: "Баланс и наклон на одной ноге",
    venues: ["home", "gym", "outdoor", "mixed"],
    kind: "strength",
    category: "Баланс и задняя цепь",
    level: "athletic",
    defaultDurationMin: 12,
    params: { sets: "3 подхода", reps: "8-10 на ногу", tempo: "3-1-2", rest: "60 с" },
    start: "Стопы на ширине таза, перенеси вес на опорную ногу (колено чуть мягкое, вся стопа плотно на полу). Корпус нейтральный, плечи опущены, оба крыла таза направлены строго вперёд.",
    breathing: "На спокойном вдохе плавно отводи свободную ногу назад и одновременно наклоняй ровный корпус вперёд до линии Т или чуть выше (контролируй ровный таз). На ровном выдохе возвращайся вверх за счёт ягодицы опорной ноги.",
    mistakes: [
      "Разворот таза вбок к потолку - мысленно направляй носок задней ноги строго в пол.",
      "Округление спины вместо наклона от таза - держи грудь раскрытой и шею в линию со спиной.",
      "Потеря баланса с рывками - начинай с лёгкого касания пальцами опоры или меньшей амплитуды.",
    ],
    easierId: "balance_single_leg_support",
    saferId: "balance_single_leg_support",
    contraFlags: ["noValsalva", "noStraining", "noHeadDown", "noHyperextension"],
  },
  {
    id: "ma_thoracic_rotation_open",
    title: "Вращение грудного отдела лёжа на боку",
    venues: ["home", "gym", "mixed"],
    kind: "mobility",
    category: "Ротация и корпус",
    defaultDurationMin: 10,
    params: { sets: "2-3 подхода", reps: "8 на сторону", tempo: "3-2-3", rest: "30 с" },
    start: "Ляг на бок, нижняя нога выпрямлена, верхнее колено согнуто под 90 градусов и спокойно лежит на полу или валике, чтобы таз оставался неподвижным. Обе руки вытянуты перед грудью ладонь к ладони, шея на удобной опоре.",
    breathing: "На спокойном вдохе веди верхнюю руку дугой назад и раскрывай грудную клетку к потолку, провожая ладонь взглядом (не отрывая колено от опоры). На длинном выдохе мягко задержись на 2 секунды и верни руку обратно.",
    mistakes: [
      "Скручивание таза и отрыв верхнего колена - фиксируй колено на подушке, двигается только грудной отдел.",
      "Рывок прямой рукой далеко вниз за спину - оставайся в приятной комфортной амплитуде без боли в плече.",
      "Запрокидывание головы - спокойно поворачивай взгляд вместе с грудной клеткой.",
    ],
    easierId: "thoracic_open_wall",
    saferId: "neck_shoulders_release",
    contraFlags: ["noEndRangeStretch", "noAbdominalCompression"],
  },
  {
    id: "ma_ankle_footwork_hops_low",
    title: "Лёгкая работа стоп и перемещения в стойке",
    venues: ["home", "gym", "outdoor", "mixed"],
    kind: "cardio",
    category: "Работа стоп и ритм",
    level: "athletic",
    defaultDurationMin: 12,
    params: { sets: "4 раунда", reps: "90 с работа / 60 с отдых", tempo: "лёгкий живой шаг", rest: "60 с" },
    start: "Встань в удобную широкую стойку на чуть мягких коленях, центр тяжести низкий и собранный, плечи свободно опущены, кисти мягко перед корпусом. Выбери ровную нескользкую поверхность.",
    breathing: "Дыши ровно и свободно носом или через рот, выполняя быстрые тихие перемещения вперёд-назад и в стороны без скрещивания ног. В паузе 60 с спокойно ходи и восстанавливай дыхание.",
    mistakes: [
      "Скрещивание стоп при шаге в сторону - двигай сначала ближайшую к направлению ногу.",
      "Жёсткое приземление на пятки и прямые колени - оставляй шаг мягким и тихим на передней трети стопы.",
      "Подъём плеч и зажим шеи - сохраняй расслабленный верх тела и лёгкую пружину в голеностопе.",
    ],
    easierId: "walk_home_15",
    saferId: "mobility_ankle_hip",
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
  gym_seated_row_machine: "/visuals/ex-gym-seated-row-machine.webp",
  gym_chest_press_machine: "/visuals/ex-gym-chest-press-machine.webp",
  gym_leg_curl_seated: "/visuals/ex-gym-leg-curl-seated.webp",
  cool_calf_stretch: "/visuals/workout-recovery.webp",
  posture_chin_tuck: "/visuals/workout-recovery.webp",
  gym_goblet_squat: "/visuals/ex-gym-goblet-squat.webp",
  gym_rdl_dumbbell: "/visuals/ex-gym-rdl-dumbbell.webp",
  gym_incline_db_press: "/visuals/ex-gym-incline-db-press.webp",
  gym_lat_pulldown: "/visuals/ex-gym-lat-pulldown.webp",
  gym_overhead_db_press: "/visuals/workout-gym.webp",
  gym_bulgarian_split_squat: "/visuals/ex-gym-bulgarian-split-squat.webp",
  gym_face_pull: "/visuals/ex-scapula-squeeze.webp",
  gym_arms_superset: "/visuals/workout-gym.webp",
  home_pushup_full: "/visuals/ex-wall-pushup.webp",
  home_pullup_or_inv_row: "/visuals/ex-scapula-squeeze.webp",
  home_pike_pushup: "/visuals/ex-wall-pushup.webp",
  home_bench_dips: "/visuals/workout-home.webp",
  gym_leg_press: "/visuals/ex-gym-leg-press.webp",
  gym_leg_extension_machine: "/visuals/ex-gym-leg-extension.webp",
  home_reverse_lunge: "/visuals/workout-home.webp",
  home_split_squat_bw: "/visuals/workout-home.webp",
  core_deadbug_controlled: "/visuals/ex-glute-bridge.webp",
  cardio_brisk_intervals: "/visuals/workout-outdoor.webp",
  gym_barbell_squat: "/visuals/ex-gym-barbell-squat.webp",
  gym_hip_thrust: "/visuals/ex-gym-hip-thrust.webp",
  gym_leg_curl_lying: "/visuals/ex-gym-leg-curl-lying.webp",
  gym_calf_raise_machine: "/visuals/ex-gym-calf-raise.webp",
  gym_barbell_bench_press: "/visuals/ex-gym-barbell-bench-press.webp",
  gym_pec_deck_fly: "/visuals/ex-gym-pec-deck-fly.webp",
  gym_dips_machine: "/visuals/ex-gym-dips-machine.webp",
  gym_chest_supported_row: "/visuals/workout-gym.webp",
  gym_assisted_pullup: "/visuals/workout-gym.webp",
  gym_back_extension: "/visuals/workout-gym.webp",
  gym_lateral_raise: "/visuals/workout-gym.webp",
  gym_rear_delt_fly: "/visuals/workout-gym.webp",
  gym_biceps_curl: "/visuals/workout-gym.webp",
  gym_hammer_curl: "/visuals/workout-gym.webp",
  gym_triceps_rope_pushdown: "/visuals/workout-gym.webp",
  gym_cable_crunch: "/visuals/workout-gym.webp",
  gym_pallof_press: "/visuals/workout-gym.webp",
  gym_captains_chair_knee_raise: "/visuals/workout-gym.webp",
  ma_hip_mobility_90_90: "/visuals/workout-home.webp",
  ma_cossack_shift_controlled: "/visuals/workout-home.webp",
  ma_single_leg_rdl_reach: "/visuals/workout-home.webp",
  ma_thoracic_rotation_open: "/visuals/workout-recovery.webp",
  ma_ankle_footwork_hops_low: "/visuals/workout-outdoor.webp",
};

for (const ex of EXERCISES) {
  if (!ex.image && EXERCISE_IMAGE_MAP[ex.id]) {
    ex.image = EXERCISE_IMAGE_MAP[ex.id];
  }
}

export const EXERCISE_PHOTO_WOMEN_MAP: Record<string, string | readonly string[]> = {
  gym_barbell_squat: "/visuals/fit-w/gym-barbell-squat.webp",
  gym_goblet_squat: "/visuals/fit-w/gym-goblet-squat.webp",
  gym_rdl_dumbbell: "/visuals/fit-w/gym-rdl-dumbbell.webp",
  gym_bulgarian_split_squat: "/visuals/fit-w/gym-bulgarian-split-squat.webp",
  gym_hip_thrust: [
    "/visuals/fit-w/gym-hip-thrust.webp",
    "/visuals/fit-w/gym-hip-thrust-2.webp",
  ],
  gym_leg_press: "/visuals/fit-w/gym-leg-press.webp",
  gym_leg_extension_machine: "/visuals/fit-w/gym-leg-extension.webp",
  gym_leg_curl_lying: "/visuals/fit-w/gym-leg-curl-lying.webp",
  gym_leg_curl_seated: [
    "/visuals/fit-w/gym-leg-curl-seated.webp",
    "/visuals/fit-w/gym-leg-curl-seated-2.webp",
    "/visuals/fit-w/gym-leg-curl-seated-3.webp",
  ],
  gym_calf_raise_machine: "/visuals/fit-w/gym-calf-raise.webp",
  gym_barbell_bench_press: "/visuals/fit-w/gym-barbell-bench-press.webp",
  gym_incline_db_press: "/visuals/fit-w/gym-incline-db-press.webp",
  gym_chest_press_machine: "/visuals/fit-w/gym-chest-press-machine.webp",
  gym_pec_deck_fly: "/visuals/fit-w/gym-pec-deck-fly.webp",
  gym_dips_machine: "/visuals/fit-w/gym-dips-machine.webp",
  gym_lat_pulldown: [
    "/visuals/fit-w/gym-lat-pulldown.webp",
    "/visuals/fit-w/gym-lat-pulldown-2.webp",
    "/visuals/fit-w/gym-lat-pulldown-3.webp",
  ],
  gym_seated_row_machine: "/visuals/fit-w/gym-seated-row-machine.webp",
  incline_dumbbell_row: "/visuals/fit-w/gym-incline-db-row.webp",
  gym_assisted_pullup: "/visuals/fit-w/gym-assisted-pullup.webp",
  gym_back_extension: [
    "/visuals/fit-w/gym-back-extension.webp",
    "/visuals/fit-w/gym-back-extension-2.webp",
    "/visuals/fit-w/gym-back-extension-3.webp",
  ],
  gym_overhead_db_press: [
    "/visuals/fit-w/gym-overhead-db-press-2.webp",
    "/visuals/fit-w/gym-overhead-db-press-3.webp",
    "/visuals/fit-w/gym-overhead-db-press-4.webp",
  ],
  gym_lateral_raise: "/visuals/fit-w/gym-lateral-raise.webp",
  gym_rear_delt_fly: "/visuals/fit-w/gym-rear-delt-fly.webp",
  gym_face_pull: [
    "/visuals/fit-w/gym-face-pull.webp",
    "/visuals/fit-w/gym-face-pull-2.webp",
    "/visuals/fit-w/gym-face-pull-3.webp",
  ],
  gym_biceps_curl: [
    "/visuals/fit-w/gym-biceps-curl-2.webp",
    "/visuals/fit-w/gym-biceps-curl-3.webp",
    "/visuals/fit-w/gym-biceps-curl-4.webp",
  ],
  gym_hammer_curl: [
    "/visuals/fit-w/gym-hammer-curl-2.webp",
    "/visuals/fit-w/gym-hammer-curl-3.webp",
    "/visuals/fit-w/gym-hammer-curl-4.webp",
  ],
  gym_triceps_rope_pushdown: "/visuals/fit-w/gym-triceps-rope-pushdown.webp",
  gym_cable_crunch: [
    "/visuals/fit-w/gym-cable-crunch-2.webp",
    "/visuals/fit-w/gym-cable-crunch-3.webp",
  ],
  gym_pallof_press: [
    "/visuals/fit-w/gym-pallof-press.webp",
    "/visuals/fit-w/gym-pallof-press-2.webp",
    "/visuals/fit-w/gym-pallof-press-3.webp",
  ],
  ma_hip_mobility_90_90: "/visuals/fit-w/ma-hip-90-90.webp",
  ma_cossack_shift_controlled: "/visuals/fit-w/ma-cossack-shift.webp",
  ma_single_leg_rdl_reach: "/visuals/fit-w/ma-single-leg-rdl.webp",
  ma_thoracic_rotation_open: [
    "/visuals/fit-w/ma-thoracic-rotation-2.webp",
    "/visuals/fit-w/ma-thoracic-rotation-3.webp",
    "/visuals/fit-w/ma-thoracic-rotation-4.webp",
  ],
  ma_ankle_footwork_hops_low: "/visuals/fit-w/ma-footwork.webp",
  walk_treadmill_25: [
    "/visuals/fit-w/walk-treadmill-25.webp",
    "/visuals/fit-w/walk-treadmill-25-2.webp",
    "/visuals/fit-w/walk-treadmill-25-3.webp",
    "/visuals/fit-w/walk-treadmill-25-4.webp",
  ],
  walk_home_15: [
    "/visuals/fit-w/walk-home-15.webp",
    "/visuals/fit-w/walk-home-15-2.webp",
    "/visuals/fit-w/walk-home-15-3.webp",
    "/visuals/fit-w/walk-home-15-4.webp",
  ],
  breath_box_calm: [
    "/visuals/fit-w/breath-box-calm.webp",
    "/visuals/fit-w/breath-box-calm-2.webp",
    "/visuals/fit-w/breath-box-calm-3.webp",
    "/visuals/fit-w/breath-box-calm-4.webp",
  ],
  breath_exhale_long: [
    "/visuals/fit-w/breath-box-calm.webp",
    "/visuals/fit-w/breath-box-calm-2.webp",
    "/visuals/fit-w/breath-box-calm-3.webp",
    "/visuals/fit-w/breath-box-calm-4.webp",
  ],
  neck_shoulders_release: [
    "/visuals/fit-w/neck-shoulders-release.webp",
    "/visuals/fit-w/neck-shoulders-release-2.webp",
    "/visuals/fit-w/neck-shoulders-release-3.webp",
    "/visuals/fit-w/neck-shoulders-release-4.webp",
  ],
  thoracic_open_wall: [
    "/visuals/fit-w/thoracic-open-wall.webp",
    "/visuals/fit-w/thoracic-open-wall-2.webp",
    "/visuals/fit-w/thoracic-open-wall-3.webp",
    "/visuals/fit-w/thoracic-open-wall-4.webp",
  ],
  mobility_ankle_hip: [
    "/visuals/fit-w/mobility-ankle-hip.webp",
    "/visuals/fit-w/mobility-ankle-hip-2.webp",
    "/visuals/fit-w/mobility-ankle-hip-3.webp",
    "/visuals/fit-w/mobility-ankle-hip-4.webp",
  ],
  seated_cat_cow: [
    "/visuals/fit-w/seated-cat-cow.webp",
    "/visuals/fit-w/seated-cat-cow-2.webp",
    "/visuals/fit-w/seated-cat-cow-3.webp",
    "/visuals/fit-w/seated-cat-cow-4.webp",
  ],
  scapula_squeeze: [
    "/visuals/fit-w/scapula-squeeze.webp",
    "/visuals/fit-w/scapula-squeeze-2.webp",
  ],
  wall_pushup: [
    "/visuals/fit-w/wall-pushup.webp",
    "/visuals/fit-w/wall-pushup-2.webp",
    "/visuals/fit-w/wall-pushup-3.webp",
    "/visuals/fit-w/wall-pushup-4.webp",
  ],
  towel_row_standing: [
    "/visuals/fit-w/towel-row-standing.webp",
    "/visuals/fit-w/towel-row-standing-2.webp",
  ],
  balance_single_leg_support: [
    "/visuals/fit-w/balance-single-leg-support.webp",
    "/visuals/fit-w/balance-single-leg-support-2.webp",
    "/visuals/fit-w/balance-single-leg-support-3.webp",
    "/visuals/fit-w/balance-single-leg-support-4.webp",
  ],
  glute_bridge_gentle: [
    "/visuals/fit-w/glute-bridge-gentle.webp",
    "/visuals/fit-w/glute-bridge-gentle-2.webp",
    "/visuals/fit-w/glute-bridge-gentle-3.webp",
  ],
  seated_leg_ext_iso: [
    "/visuals/fit-w/seated-leg-ext-iso.webp",
    "/visuals/fit-w/seated-leg-ext-iso-2.webp",
    "/visuals/fit-w/seated-leg-ext-iso-3.webp",
    "/visuals/fit-w/seated-leg-ext-iso-4.webp",
  ],
  heel_raise_support: [
    "/visuals/fit-w/heel-raise-support.webp",
    "/visuals/fit-w/heel-raise-support-2.webp",
    "/visuals/fit-w/heel-raise-support-3.webp",
  ],
  wall_angel_gentle: [
    "/visuals/fit-w/wall-angel-gentle.webp",
    "/visuals/fit-w/wall-angel-gentle-2.webp",
    "/visuals/fit-w/wall-angel-gentle-3.webp",
    "/visuals/fit-w/wall-angel-gentle-4.webp",
  ],
  seated_march_calm: [
    "/visuals/fit-w/seated-march-calm.webp",
    "/visuals/fit-w/seated-march-calm-2.webp",
    "/visuals/fit-w/seated-march-calm-3.webp",
  ],
  band_side_step: "/visuals/fit-w/band-side-step.webp",
  side_lying_clamshell: [
    "/visuals/fit-w/side-lying-clamshell.webp",
    "/visuals/fit-w/side-lying-clamshell-2.webp",
    "/visuals/fit-w/side-lying-clamshell-3.webp",
    "/visuals/fit-w/side-lying-clamshell-4.webp",
  ],
  chair_squat_controlled: [
    "/visuals/fit-w/chair-squat-controlled.webp",
    "/visuals/fit-w/chair-squat-controlled-2.webp",
    "/visuals/fit-w/chair-squat-controlled-3.webp",
    "/visuals/fit-w/chair-squat-controlled-4.webp",
  ],
  band_external_rotation: [
    "/visuals/fit-w/band-external-rotation.webp",
    "/visuals/fit-w/band-external-rotation-2.webp",
    "/visuals/fit-w/band-external-rotation-3.webp",
  ],
  cool_calf_stretch: [
    "/visuals/fit-w/cool-calf-stretch.webp",
    "/visuals/fit-w/cool-calf-stretch-2.webp",
    "/visuals/fit-w/cool-calf-stretch-3.webp",
    "/visuals/fit-w/cool-calf-stretch-4.webp",
  ],
  posture_chin_tuck: [
    "/visuals/fit-w/posture-chin-tuck.webp",
    "/visuals/fit-w/posture-chin-tuck-2.webp",
    "/visuals/fit-w/posture-chin-tuck-3.webp",
    "/visuals/fit-w/posture-chin-tuck-4.webp",
  ],
  home_pushup_full: [
    "/visuals/fit-w/home-pushup-full.webp",
    "/visuals/fit-w/home-pushup-full-2.webp",
    "/visuals/fit-w/home-pushup-full-3.webp",
    "/visuals/fit-w/home-pushup-full-4.webp",
  ],
  home_pullup_or_inv_row: [
    "/visuals/fit-w/home-pullup-or-inv-row.webp",
    "/visuals/fit-w/home-pullup-or-inv-row-2.webp",
    "/visuals/fit-w/home-pullup-or-inv-row-3.webp",
    "/visuals/fit-w/home-pullup-or-inv-row-4.webp",
  ],
  home_pike_pushup: [
    "/visuals/fit-w/home-pike-pushup.webp",
    "/visuals/fit-w/home-pike-pushup-2.webp",
    "/visuals/fit-w/home-pike-pushup-3.webp",
    "/visuals/fit-w/home-pike-pushup-4.webp",
  ],
  home_bench_dips: [
    "/visuals/fit-w/home-bench-dips.webp",
    "/visuals/fit-w/home-bench-dips-2.webp",
  ],
  home_reverse_lunge: [
    "/visuals/fit-w/home-reverse-lunge.webp",
    "/visuals/fit-w/home-reverse-lunge-2.webp",
    "/visuals/fit-w/home-reverse-lunge-3.webp",
    "/visuals/fit-w/home-reverse-lunge-4.webp",
  ],
  home_split_squat_bw: [
    "/visuals/fit-w/home-split-squat-bw.webp",
    "/visuals/fit-w/home-split-squat-bw-2.webp",
    "/visuals/fit-w/home-split-squat-bw-3.webp",
    "/visuals/fit-w/home-split-squat-bw-4.webp",
  ],
  core_deadbug_controlled: [
    "/visuals/fit-w/core-deadbug-controlled.webp",
    "/visuals/fit-w/core-deadbug-controlled-2.webp",
    "/visuals/fit-w/core-deadbug-controlled-3.webp",
    "/visuals/fit-w/core-deadbug-controlled-4.webp",
  ],
};

export const EXERCISE_PHOTO_MEN_MAP: Record<string, string | readonly string[]> = {
  gym_barbell_squat: "/visuals/fit-m/gym-barbell-squat.webp",
  gym_goblet_squat: [
    "/visuals/fit-m/gym-goblet-squat.webp",
    "/visuals/fit-m/gym-goblet-squat-2.webp",
    "/visuals/fit-m/gym-goblet-squat-3.webp",
  ],
  gym_rdl_dumbbell: "/visuals/fit-m/gym-rdl-dumbbell.webp",
  gym_bulgarian_split_squat: "/visuals/fit-m/gym-bulgarian-split-squat.webp",
  gym_hip_thrust: [
    "/visuals/fit-m/gym-hip-thrust.webp",
    "/visuals/fit-m/gym-hip-thrust-2.webp",
  ],
  gym_leg_press: "/visuals/fit-m/gym-leg-press.webp",
  gym_leg_extension_machine: "/visuals/fit-m/gym-leg-extension.webp",
  gym_leg_curl_lying: "/visuals/fit-m/gym-leg-curl-lying.webp",
  gym_leg_curl_seated: [
    "/visuals/fit-m/gym-leg-curl-seated.webp",
    "/visuals/fit-m/gym-leg-curl-seated-2.webp",
    "/visuals/fit-m/gym-leg-curl-seated-3.webp",
  ],
  gym_calf_raise_machine: "/visuals/fit-m/gym-calf-raise.webp",
  gym_barbell_bench_press: "/visuals/fit-m/gym-barbell-bench-press.webp",
  gym_incline_db_press: "/visuals/fit-m/gym-incline-db-press.webp",
  gym_chest_press_machine: "/visuals/fit-m/gym-chest-press-machine.webp",
  gym_pec_deck_fly: "/visuals/fit-m/gym-pec-deck-fly.webp",
  gym_dips_machine: "/visuals/fit-m/gym-dips-machine.webp",
  gym_lat_pulldown: "/visuals/fit-m/gym-lat-pulldown.webp",
  gym_seated_row_machine: "/visuals/fit-m/gym-seated-row-machine.webp",
  gym_chest_supported_row: [
    "/visuals/fit-m/gym-chest-supported-row.webp",
    "/visuals/fit-m/gym-chest-supported-row-2.webp",
  ],
  incline_dumbbell_row: "/visuals/fit-m/gym-incline-db-row.webp",
  gym_assisted_pullup: "/visuals/fit-m/gym-assisted-pullup.webp",
  gym_back_extension: [
    "/visuals/fit-m/gym-back-extension.webp",
    "/visuals/fit-m/gym-back-extension-2.webp",
  ],
  gym_overhead_db_press: [
    "/visuals/fit-m/gym-overhead-db-press-2.webp",
    "/visuals/fit-m/gym-overhead-db-press-3.webp",
    "/visuals/fit-m/gym-overhead-db-press-4.webp",
  ],
  gym_lateral_raise: [
    "/visuals/fit-m/gym-lateral-raise.webp",
    "/visuals/fit-m/gym-lateral-raise-2.webp",
    "/visuals/fit-m/gym-lateral-raise-3.webp",
  ],
  gym_rear_delt_fly: "/visuals/fit-m/gym-rear-delt-fly.webp",
  gym_biceps_curl: "/visuals/fit-m/gym-biceps-curl.webp",
  gym_hammer_curl: "/visuals/fit-m/gym-hammer-curl.webp",
  gym_triceps_rope_pushdown: [
    "/visuals/fit-m/gym-triceps-rope-pushdown.webp",
    "/visuals/fit-m/gym-triceps-rope-pushdown-2.webp",
    "/visuals/fit-m/gym-triceps-rope-pushdown-3.webp",
  ],
  gym_cable_crunch: [
    "/visuals/fit-m/gym-cable-crunch-2.webp",
    "/visuals/fit-m/gym-cable-crunch-3.webp",
    "/visuals/fit-m/gym-cable-crunch-4.webp",
  ],
  gym_pallof_press: [
    "/visuals/fit-m/gym-pallof-press.webp",
    "/visuals/fit-m/gym-pallof-press-2.webp",
  ],
  gym_captains_chair_knee_raise: "/visuals/fit-m/gym-captains-chair-knee-raise.webp",
  ma_hip_mobility_90_90: "/visuals/fit-m/ma-hip-90-90.webp",
  ma_cossack_shift_controlled: "/visuals/fit-m/ma-cossack-shift.webp",
  ma_single_leg_rdl_reach: "/visuals/fit-m/ma-single-leg-rdl.webp",
  ma_thoracic_rotation_open: [
    "/visuals/fit-m/ma-thoracic-rotation-2.webp",
    "/visuals/fit-m/ma-thoracic-rotation-3.webp",
    "/visuals/fit-m/ma-thoracic-rotation-4.webp",
  ],
  ma_ankle_footwork_hops_low: "/visuals/fit-m/ma-footwork.webp",
  home_pullup_or_inv_row: "/visuals/fit-m/home-pullup.webp",
  walk_treadmill_25: [
    "/visuals/fit-m/walk-treadmill-25.webp",
    "/visuals/fit-m/walk-treadmill-25-2.webp",
    "/visuals/fit-m/walk-treadmill-25-3.webp",
  ],
  walk_home_15: [
    "/visuals/fit-m/walk-home-15.webp",
    "/visuals/fit-m/walk-home-15-2.webp",
  ],
  breath_box_calm: [
    "/visuals/fit-m/breath-box-calm.webp",
    "/visuals/fit-m/breath-box-calm-2.webp",
  ],
  breath_exhale_long: [
    "/visuals/fit-m/breath-box-calm.webp",
    "/visuals/fit-m/breath-box-calm-2.webp",
  ],
  neck_shoulders_release: [
    "/visuals/fit-m/neck-shoulders-release.webp",
    "/visuals/fit-m/neck-shoulders-release-2.webp",
  ],
  thoracic_open_wall: [
    "/visuals/fit-m/thoracic-open-wall.webp",
    "/visuals/fit-m/thoracic-open-wall-2.webp",
  ],
  mobility_ankle_hip: [
    "/visuals/fit-m/mobility-ankle-hip.webp",
    "/visuals/fit-m/mobility-ankle-hip-2.webp",
  ],
  seated_cat_cow: [
    "/visuals/fit-m/seated-cat-cow.webp",
    "/visuals/fit-m/seated-cat-cow-2.webp",
  ],
  scapula_squeeze: [
    "/visuals/fit-m/scapula-squeeze.webp",
    "/visuals/fit-m/scapula-squeeze-2.webp",
  ],
  wall_pushup: [
    "/visuals/fit-m/wall-pushup.webp",
    "/visuals/fit-m/wall-pushup-2.webp",
  ],
  towel_row_standing: "/visuals/fit-m/towel-row-standing.webp",
  balance_single_leg_support: [
    "/visuals/fit-m/balance-single-leg-support.webp",
    "/visuals/fit-m/balance-single-leg-support-2.webp",
  ],
  glute_bridge_gentle: [
    "/visuals/fit-m/glute-bridge-gentle.webp",
    "/visuals/fit-m/glute-bridge-gentle-2.webp",
  ],
  seated_leg_ext_iso: [
    "/visuals/fit-m/seated-leg-ext-iso.webp",
    "/visuals/fit-m/seated-leg-ext-iso-2.webp",
  ],
  heel_raise_support: [
    "/visuals/fit-m/heel-raise-support.webp",
    "/visuals/fit-m/heel-raise-support-2.webp",
  ],
  wall_angel_gentle: [
    "/visuals/fit-m/wall-angel-gentle.webp",
    "/visuals/fit-m/wall-angel-gentle-2.webp",
  ],
  seated_march_calm: [
    "/visuals/fit-m/seated-march-calm.webp",
    "/visuals/fit-m/seated-march-calm-2.webp",
  ],
  band_side_step: [
    "/visuals/fit-m/band-side-step.webp",
    "/visuals/fit-m/band-side-step-2.webp",
  ],
  side_lying_clamshell: [
    "/visuals/fit-m/side-lying-clamshell.webp",
    "/visuals/fit-m/side-lying-clamshell-2.webp",
  ],
  chair_squat_controlled: [
    "/visuals/fit-m/chair-squat-controlled.webp",
    "/visuals/fit-m/chair-squat-controlled-2.webp",
  ],
  band_external_rotation: "/visuals/fit-m/band-external-rotation.webp",
  cool_calf_stretch: [
    "/visuals/fit-m/cool-calf-stretch.webp",
    "/visuals/fit-m/cool-calf-stretch-2.webp",
  ],
  posture_chin_tuck: [
    "/visuals/fit-m/posture-chin-tuck.webp",
    "/visuals/fit-m/posture-chin-tuck-2.webp",
  ],
  home_pushup_full: [
    "/visuals/fit-m/home-pushup-full.webp",
    "/visuals/fit-m/home-pushup-full-2.webp",
    "/visuals/fit-m/home-pushup-full-3.webp",
  ],
  home_pike_pushup: [
    "/visuals/fit-m/home-pike-pushup.webp",
    "/visuals/fit-m/home-pike-pushup-2.webp",
  ],
  home_bench_dips: [
    "/visuals/fit-m/home-bench-dips.webp",
    "/visuals/fit-m/home-bench-dips-2.webp",
  ],
  home_reverse_lunge: [
    "/visuals/fit-m/home-reverse-lunge.webp",
    "/visuals/fit-m/home-reverse-lunge-2.webp",
    "/visuals/fit-m/home-reverse-lunge-3.webp",
  ],
  home_split_squat_bw: [
    "/visuals/fit-m/home-split-squat-bw.webp",
    "/visuals/fit-m/home-split-squat-bw-2.webp",
  ],
  core_deadbug_controlled: [
    "/visuals/fit-m/core-deadbug-controlled.webp",
    "/visuals/fit-m/core-deadbug-controlled-2.webp",
    "/visuals/fit-m/core-deadbug-controlled-3.webp",
  ],
};

/** Returns all sex-matched photo variant URLs for an exercise, or `[]`. */
export function getExerciseImages(exId: string, userSex?: string | null): string[] {
  const map =
    userSex === "male"
      ? EXERCISE_PHOTO_WOMEN_MAP
      : userSex === "female"
        ? EXERCISE_PHOTO_MEN_MAP
        : undefined;
  const entry = map?.[exId];
  if (!entry) return [];
  return typeof entry === "string" ? [entry] : [...entry];
}

/** Returns a single sex-matched photo URL (picking deterministically when `variantSeed` is provided) or falls back to `ex.image`. */
export function getExerciseImage(
  ex: ExerciseItem,
  userSex?: string | null,
  variantSeed?: number,
): string | undefined {
  const map =
    userSex === "male"
      ? EXERCISE_PHOTO_WOMEN_MAP
      : userSex === "female"
        ? EXERCISE_PHOTO_MEN_MAP
        : undefined;
  const entry = map?.[ex.id];
  if (typeof entry === "string") return entry;
  if (entry && entry.length > 0) {
    const idx =
      variantSeed != null && Number.isFinite(variantSeed)
        ? Math.abs(Math.floor(variantSeed)) % entry.length
        : Math.floor(Math.random() * entry.length);
    return entry[idx];
  }
  const workoutMatch = ex.image?.match(/^\/visuals\/(workout-(?:gym|home|outdoor|recovery))\.webp$/);
  if (workoutMatch) {
    return getUiVisual(workoutMatch[1] as UiVisualKey, userSex, variantSeed);
  }
  return ex.image;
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
  if (venue === "gym" && preferredKind === "walk") {
    const gymWalk = sortPreferred(filterSafeExercises(flags, "gym", "walk"));
    if (gymWalk.length) return gymWalk[0];
  }
  const anyVenueKind = sortPreferred(filterSafeExercises(flags, "mixed", preferredKind).filter((e) => !usedIds.has(e.id)));
  if (anyVenueKind.length) return anyVenueKind[0];
  const anySafe = sortPreferred(filterSafeExercises(flags, venue).filter((e) => !usedIds.has(e.id)));
  if (anySafe.length) return anySafe[0];
  const fallback = sortPreferred(filterSafeExercises(flags, "mixed").filter((e) => !usedIds.has(e.id)));
  if (fallback.length) return fallback[0];
  return EXERCISES[0];
}
