import type { CyclePhase } from "./types";
import { addDaysIso, isIsoDate } from "./nutrition";

export interface CycleStatus {
  lastStart: string;
  cycleLength: number;
  day: number;
  phase: CyclePhase;
  phaseLabel: string;
  tip: string;
}

const PHASE_LABEL: Record<CyclePhase, string> = {
  menstrual: "Менструальная",
  follicular: "Фолликулярная",
  ovulation: "Овуляция",
  luteal: "Лютеиновая",
  unknown: "Не указана",
};

const PHASE_TIP: Record<CyclePhase, string> = {
  menstrual: "Больше тепла, воды, мягкой нагрузки и продуктов с железом.",
  follicular: "Обычно больше энергии - хорошо заходят прогулки и спокойная сила.",
  ovulation: "Пик энергии, но при чувствительных суставах держи ровную амплитуду.",
  luteal: "Возможен более высокий аппетит и задержка воды - держи белок и спокойный ритм.",
  unknown: "Укажи дату начала последних месячных или текущий день цикла.",
};

export function clampCycleLength(value: unknown, fallback = 28): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(40, Math.max(21, Math.round(n)));
}

/** Converts "current day of cycle" (1..40) to an approximate last start ISO date. */
export function startFromCycleDay(todayIso: string, currentDay: number): string {
  const day = Math.min(40, Math.max(1, Math.round(currentDay)));
  return addDaysIso(todayIso, -(day - 1));
}

function diffDaysIso(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split("-").map(Number);
  const [ty, tm, td] = toIso.split("-").map(Number);
  const ms = Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd);
  return Math.round(ms / 86_400_000);
}

/**
 * Deterministic cycle day & phase calculator.
 * - Day 1..5: menstrual
 * - Ovulation center: cycleLength - 14 (±1 day window)
 * - Between 6 and ovulation-2: follicular
 * - After ovulation+1: luteal
 */
export function computeCycleStatus(
  lastStart: string | null | undefined,
  cycleLengthRaw: number | null | undefined,
  todayIso: string,
): CycleStatus | null {
  if (!lastStart || !isIsoDate(lastStart) || !isIsoDate(todayIso)) return null;
  const cycleLength = clampCycleLength(cycleLengthRaw ?? 28);
  const rawDiff = diffDaysIso(lastStart, todayIso);
  if (rawDiff < 0) return null;
  const day = (rawDiff % cycleLength) + 1;
  const ovCenter = Math.max(10, cycleLength - 14);
  const ovStart = ovCenter - 1;
  const ovEnd = ovCenter + 1;

  let phase: CyclePhase = "luteal";
  if (day <= 5) phase = "menstrual";
  else if (day < ovStart) phase = "follicular";
  else if (day <= ovEnd) phase = "ovulation";
  else phase = "luteal";

  return {
    lastStart,
    cycleLength,
    day,
    phase,
    phaseLabel: PHASE_LABEL[phase],
    tip: PHASE_TIP[phase],
  };
}
