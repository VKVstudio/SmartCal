import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { hashPin, verifyPin } from "../shared/crypto";
import {
  isAcceptableNewPassword,
  isWithinPasswordLimit,
  PASSWORD_MAX_LENGTH,
  readPassword,
} from "../shared/password";

const LONG_PASSWORD = "Ab3xK-9mPqR-7vTnW-4cYzH";

describe("password rules", () => {
  it("accepts long alphanumeric passwords with hyphens and symbols", () => {
    expect(isAcceptableNewPassword(LONG_PASSWORD)).toBe(true);
    expect(isAcceptableNewPassword("1950")).toBe(true);
    expect(isAcceptableNewPassword("p@ss w0rd!")).toBe(true);
    expect(isAcceptableNewPassword("x".repeat(PASSWORD_MAX_LENGTH))).toBe(true);
  });

  it("rejects too short, too long, and control characters", () => {
    expect(isAcceptableNewPassword("abc")).toBe(false);
    expect(isAcceptableNewPassword("x".repeat(PASSWORD_MAX_LENGTH + 1))).toBe(false);
    expect(isAcceptableNewPassword("good\npass")).toBe(false);
    expect(isWithinPasswordLimit("")).toBe(false);
    expect(isWithinPasswordLimit("x".repeat(PASSWORD_MAX_LENGTH + 1))).toBe(false);
  });

  it("strips pasted newlines without trimming other characters", () => {
    expect(readPassword(`${LONG_PASSWORD}\n`)).toBe(LONG_PASSWORD);
    expect(readPassword(" 1950 ")).toBe(" 1950 ");
  });

  it("hashes and verifies a long password", async () => {
    const stored = await hashPin(LONG_PASSWORD);
    expect(await verifyPin(LONG_PASSWORD, stored)).toBe(true);
    expect(await verifyPin("1950", stored)).toBe(false);
  });
});

describe("login and password form markup", () => {
  const main = readFileSync(resolve("src/main.ts"), "utf8");
  const login = readFileSync(resolve("src/views/login.ts"), "utf8");
  const profile = readFileSync(resolve("src/views/profile.ts"), "utf8");
  const i18n = readFileSync(resolve("src/i18n/ru.ts"), "utf8");

  it("lets users paste long passwords on login", () => {
    expect(login).toContain('type="${state.showPassword ? "text" : "password"}"');
    expect(login).toContain('autocomplete="current-password"');
    expect(login).toContain("PASSWORD_MAX_LENGTH");
    expect(login).not.toContain('maxlength="8"');
    expect(login).not.toContain('inputmode="numeric" autocomplete="one-time-code"');
    expect(login).not.toContain("Локально: Валерий / 1950");
  });

  it("exposes a settings password change form", () => {
    expect(profile).toContain('id="password-form"');
    expect(profile).toContain('autocomplete="new-password"');
    expect(main).toContain("client.pinSave");
    expect(i18n).toContain('password: "Пароль"');
    expect(i18n).not.toContain('pin: "PIN"');
  });
});
