import { describe, expect, it } from "vitest";
import { detectPlatform, installBannerHtml } from "../src/install";

describe("PWA install helpers", () => {
  it("detects iOS Safari, other iOS browsers, Android, and desktop", () => {
    expect(detectPlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1", "iPhone", 5)).toBe("ios-safari");
    expect(detectPlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 CriOS/131.0 Mobile/15E148 Safari/604.1", "iPhone", 5)).toBe("ios-other");
    expect(detectPlatform("Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36", "Linux armv8l", 5)).toBe("android");
    expect(detectPlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36", "Win32", 0)).toBe("desktop");
    expect(detectPlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15", "MacIntel", 5)).toBe("ios-safari");
  });

  it("hides banner when running standalone or dismissed", () => {
    expect(
      installBannerHtml({
        canNativePrompt: true,
        platform: "android",
        expanded: false,
        standalone: true,
        dismissed: false,
        placement: "login",
      }),
    ).toBe("");
    expect(
      installBannerHtml({
        canNativePrompt: false,
        platform: "ios-safari",
        expanded: true,
        standalone: false,
        dismissed: true,
        placement: "today",
      }),
    ).toBe("");
  });

  it("renders native install button when beforeinstallprompt is available", () => {
    const html = installBannerHtml({
      canNativePrompt: true,
      platform: "android",
      expanded: false,
      standalone: false,
      dismissed: false,
      placement: "login",
    });
    expect(html).toContain("Установить на экран «Домой»");
    expect(html).toContain("Установить");
    expect(html).toContain("data-install-action");
    expect(html).not.toContain("install-steps");
  });

  it("renders platform-specific Russian instructions when expanded without native prompt", () => {
    const iosHtml = installBannerHtml({
      canNativePrompt: false,
      platform: "ios-safari",
      expanded: true,
      standalone: false,
      dismissed: false,
      placement: "today",
    });
    expect(iosHtml).toContain("in-shell");
    expect(iosHtml).toContain("Скрыть шаги");
    expect(iosHtml).toContain("Поделиться");
    expect(iosHtml).toContain("На экран «Домой»");

    const androidHtml = installBannerHtml({
      canNativePrompt: false,
      platform: "android",
      expanded: true,
      standalone: false,
      dismissed: false,
      placement: "login",
    });
    expect(androidHtml).toContain("Установить приложение");
    expect(androidHtml).toContain("⋮");
  });
});
