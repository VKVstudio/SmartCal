import { describe, expect, it } from "vitest";
import { hashPin, signSession, verifyPin, verifySession } from "../shared/crypto";

describe("auth crypto", () => {
  it("hashes and verifies PIN", async () => {
    const stored = await hashPin("1950");
    expect(stored.startsWith("pbkdf2$")).toBe(true);
    expect(await verifyPin("1950", stored)).toBe(true);
    expect(await verifyPin("0000", stored)).toBe(false);
    const longStored = await hashPin("Ab3xK-9mPqR-7vTnW-4cYzH");
    expect(await verifyPin("Ab3xK-9mPqR-7vTnW-4cYzH", longStored)).toBe(true);
  });

  it("signs and verifies session tokens", async () => {
    const token = await signSession({ uid: 1, exp: Math.floor(Date.now() / 1000) + 60 }, "secret");
    expect(await verifySession(token, "secret")).toEqual(expect.objectContaining({ uid: 1 }));
    expect(await verifySession(token, "other")).toBeNull();
    const expired = await signSession({ uid: 1, exp: 1 }, "secret");
    expect(await verifySession(expired, "secret")).toBeNull();
  });
});
