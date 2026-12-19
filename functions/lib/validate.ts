import { isIsoDate } from "../../shared/nutrition";
import { MEAL_TYPES, type MealSource, type MealType } from "../../shared/types";
import { HttpError } from "./http";

export function requireDate(value: unknown, fallback: string): string {
  const date = typeof value === "string" && value ? value : fallback;
  if (!isIsoDate(date)) throw new HttpError("Дата должна быть в формате YYYY-MM-DD", 400);
  return date;
}

export function requireMealType(value: unknown): MealType {
  if (typeof value === "string" && MEAL_TYPES.includes(value as MealType)) return value as MealType;
  throw new HttpError("Некорректный тип приёма пищи", 400);
}

export function requireSource(value: unknown): MealSource {
  const allowed: MealSource[] = ["photo", "text", "voice", "repeat", "manual"];
  if (typeof value === "string" && allowed.includes(value as MealSource)) return value as MealSource;
  return "manual";
}

export function asPositiveId(value: string | undefined): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError("Некорректный идентификатор", 400);
  return id;
}

export function clampScore(value: unknown, fallback: number | null = null): number | null {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(5, Math.max(1, Math.round(n)));
}

export function sanitizeText(value: unknown, max = 500): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}
