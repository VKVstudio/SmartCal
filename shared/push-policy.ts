/**
 * Deterministic Web Push throttling and quiet-hours policy.
 * Hard limits:
 * - Off by default (push_enabled must be true)
 * - Quiet hours in user's local timezone (e.g. 22:00 - 09:00)
 * - At most 3 notifications per local day
 * - Minimum 2.5 hours (150 min) between consecutive notifications
 */

export const MAX_PUSH_PER_DAY = 3;
export const MIN_PUSH_INTERVAL_MIN = 150;

export interface PushPolicyInput {
  pushEnabled: boolean;
  quietFrom: string; // HH:MM
  quietTo: string;   // HH:MM
  nowHHMM: string;   // HH:MM in user's timezone
  sentTodayCount: number;
  lastSentAtMs: number | null;
  nowMs: number;
}

function toMinutes(hhmm: string, fallback: number): number {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm || "");
  if (!m) return fallback;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return fallback;
  return h * 60 + min;
}

export function isInQuietHours(nowHHMM: string, quietFrom: string, quietTo: string): boolean {
  const now = toMinutes(nowHHMM, 12 * 60);
  const from = toMinutes(quietFrom, 22 * 60);
  const to = toMinutes(quietTo, 9 * 60);
  if (from === to) return false;
  // Overnight window, e.g. 22:00 -> 09:00
  if (from > to) {
    return now >= from || now < to;
  }
  // Same-day window, e.g. 13:00 -> 15:00
  return now >= from && now < to;
}

export function canSendPush(input: PushPolicyInput): { allowed: boolean; reason: string } {
  if (!input.pushEnabled) {
    return { allowed: false, reason: "disabled" };
  }
  if (isInQuietHours(input.nowHHMM, input.quietFrom, input.quietTo)) {
    return { allowed: false, reason: "quiet_hours" };
  }
  if (input.sentTodayCount >= MAX_PUSH_PER_DAY) {
    return { allowed: false, reason: "daily_limit" };
  }
  if (input.lastSentAtMs != null) {
    const elapsedMin = (input.nowMs - input.lastSentAtMs) / 60_000;
    if (elapsedMin < MIN_PUSH_INTERVAL_MIN) {
      return { allowed: false, reason: "min_interval" };
    }
  }
  return { allowed: true, reason: "ok" };
}

export function hhmmInTimeZone(date: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(date);
    const h = parts.find((p) => p.type === "hour")?.value || "12";
    const m = parts.find((p) => p.type === "minute")?.value || "00";
    return `${h === "24" ? "00" : h}:${m}`;
  } catch {
    const h = String(date.getUTCHours()).padStart(2, "0");
    const m = String(date.getUTCMinutes()).padStart(2, "0");
    return `${h}:${m}`;
  }
}
