import { describe, expect, it } from "vitest";
import { canSendPush, isInQuietHours, MAX_PUSH_PER_DAY, MIN_PUSH_INTERVAL_MIN } from "../shared/push-policy";

describe("phase 7 quiet web push policy", () => {
  const now = Date.UTC(2026, 11, 21, 12, 0, 0);

  it("blocks when disabled", () => {
    expect(
      canSendPush({
        pushEnabled: false,
        quietFrom: "22:00",
        quietTo: "09:00",
        nowHHMM: "14:00",
        sentTodayCount: 0,
        lastSentAtMs: null,
        nowMs: now,
      }),
    ).toEqual({ allowed: false, reason: "disabled" });
  });

  it("respects overnight quiet hours", () => {
    expect(isInQuietHours("23:30", "22:00", "09:00")).toBe(true);
    expect(isInQuietHours("07:15", "22:00", "09:00")).toBe(true);
    expect(isInQuietHours("09:00", "22:00", "09:00")).toBe(false);
    expect(isInQuietHours("15:00", "22:00", "09:00")).toBe(false);
  });

  it("enforces max 3 notifications/day and >= 2.5h interval", () => {
    expect(
      canSendPush({
        pushEnabled: true,
        quietFrom: "22:00",
        quietTo: "09:00",
        nowHHMM: "18:00",
        sentTodayCount: MAX_PUSH_PER_DAY,
        lastSentAtMs: null,
        nowMs: now,
      }).reason,
    ).toBe("daily_limit");

    expect(
      canSendPush({
        pushEnabled: true,
        quietFrom: "22:00",
        quietTo: "09:00",
        nowHHMM: "15:00",
        sentTodayCount: 1,
        lastSentAtMs: now - (MIN_PUSH_INTERVAL_MIN - 10) * 60_000,
        nowMs: now,
      }).reason,
    ).toBe("min_interval");

    expect(
      canSendPush({
        pushEnabled: true,
        quietFrom: "22:00",
        quietTo: "09:00",
        nowHHMM: "15:00",
        sentTodayCount: 1,
        lastSentAtMs: now - (MIN_PUSH_INTERVAL_MIN + 5) * 60_000,
        nowMs: now,
      }).allowed,
    ).toBe(true);
  });
});
