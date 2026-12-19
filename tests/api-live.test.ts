import { describe, expect, it } from "vitest";

const base = process.env.SMARTCAL_TEST_URL;

async function login(username: string, pin: string) {
  const response = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username, pin }),
  });
  const cookie = response.headers.get("set-cookie") || "";
  return { response, cookie: cookie.split(";")[0] };
}

describe.skipIf(!base)("live API", () => {
  it("logs in both users and isolates meals", async () => {
    const health = (await fetch(`${base}/api/health`).then((r) => r.json())) as { ok: boolean };
    expect(health.ok).toBe(true);

    const a = await login("valerii", process.env.SEED_USER1_PIN || "1950");
    const b = await login("user2", process.env.SEED_USER2_PIN || "2026");
    expect(a.response.ok).toBe(true);
    expect(b.response.ok).toBe(true);

    const meal = await fetch(`${base}/api/meals`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: a.cookie },
      body: JSON.stringify({
        meal_type: "lunch",
        source: "text",
        items: [{ name: "Борщ", grams: 350, kcal: 175, protein_g: 9, fat_g: 7, carbs_g: 18, confidence: 0.8 }],
      }),
    });
    expect(meal.ok).toBe(true);

    const summaryA = (await fetch(`${base}/api/summary`, { headers: { cookie: a.cookie } }).then((r) => r.json())) as {
      meals: Array<{ items: Array<{ name: string }> }>;
    };
    const summaryB = (await fetch(`${base}/api/summary`, { headers: { cookie: b.cookie } }).then((r) => r.json())) as {
      meals: Array<{ items: Array<{ name: string }> }>;
    };
    expect(summaryA.meals.length).toBeGreaterThan(0);
    expect(summaryB.meals.some((m: { items: Array<{ name: string }> }) => m.items.some((i) => i.name === "Борщ"))).toBe(false);

    const bad = await fetch(`${base}/api/analyze/text`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: a.cookie },
      body: JSON.stringify({ text: "" }),
    });
    expect(bad.status).toBe(400);

    const noPhoto = await fetch(`${base}/api/analyze/photo`, {
      method: "POST",
      headers: { cookie: a.cookie },
    });
    expect(noPhoto.status).toBe(400);

    const checkin = await fetch(`${base}/api/health/checkins`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: a.cookie },
      body: JSON.stringify({ energy: 4, mood: 4, sleep_hours: 7 }),
    });
    expect(checkin.ok).toBe(true);

    const plan = await fetch(`${base}/api/coach/plan`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: a.cookie },
      body: JSON.stringify({}),
    });
    expect(plan.ok).toBe(true);
    const planJson = (await plan.json()) as { plan: { days: unknown[] } };
    expect(planJson.plan.days).toHaveLength(7);
  });
});
