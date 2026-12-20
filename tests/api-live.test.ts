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

describe.skipIf(!base)("live API (4 accounts, modules, recalc, medical, isolation)", () => {
  it("isolates 4 users and enforces module toggles, fast recalc, medical confirmation, and scoped cleanup", async () => {
    const health = (await fetch(`${base}/api/health`).then((r) => r.json())) as { ok: boolean };
    expect(health.ok).toBe(true);

    const accountsRes = (await fetch(`${base}/api/auth/accounts`).then((r) => r.json())) as {
      accounts: Array<{ username: string; display_name: string }>;
    };
    const usernames = accountsRes.accounts.map((a) => a.username);
    expect(usernames).toEqual(expect.arrayContaining(["valerii", "anzhela", "sonya", "anya"]));

    const uValerii = await login("valerii", process.env.SEED_USER1_PIN || "1950");
    const uAnzhela = await login("anzhela", process.env.SEED_USER2_PIN || "2026");
    const uSonya = await login("sonya", process.env.SEED_SONYA_PIN || "3031");
    const uAnya = await login("anya", process.env.SEED_ANYA_PIN || "4042");
    expect(uValerii.response.ok).toBe(true);
    expect(uAnzhela.response.ok).toBe(true);
    expect(uSonya.response.ok).toBe(true);
    expect(uAnya.response.ok).toBe(true);

    // Unauthenticated guard
    const unauth = await fetch(`${base}/api/summary`);
    expect(unauth.status).toBe(401);

    const testDate = "2026-12-01";
    // Create isolated meal, water, medical marker, and cycle log
    const mealA = await fetch(`${base}/api/meals`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: uValerii.cookie },
      body: JSON.stringify({
        date: testDate,
        meal_type: "lunch",
        source: "text",
        items: [{ name: "Тестовый борщ", grams: 350, kcal: 175, protein_g: 9, fat_g: 7, carbs_g: 18, confidence: 0.9 }],
      }),
    });
    expect(mealA.ok).toBe(true);

    await fetch(`${base}/api/water`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: uSonya.cookie },
      body: JSON.stringify({ date: testDate, ml: 1350 }),
    });
    await fetch(`${base}/api/cycle`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: uSonya.cookie },
      body: JSON.stringify({ date: testDate, phase: "follicular", symptoms: "" }),
    });

    // Cross-account isolation assertions
    const sumSonya = (await fetch(`${base}/api/summary?date=${testDate}`, { headers: { cookie: uSonya.cookie } }).then((r) => r.json())) as {
      meals: Array<{ items: Array<{ name: string }> }>;
      water_ml: number;
    };
    const sumAnzhela = (await fetch(`${base}/api/summary?date=${testDate}`, { headers: { cookie: uAnzhela.cookie } }).then((r) => r.json())) as {
      meals: Array<{ items: Array<{ name: string }> }>;
      water_ml: number;
    };
    const sumAnya = (await fetch(`${base}/api/summary?date=${testDate}`, { headers: { cookie: uAnya.cookie } }).then((r) => r.json())) as {
      meals: Array<{ items: Array<{ name: string }> }>;
      water_ml: number;
    };
    expect(sumSonya.meals.length).toBe(0);
    expect(sumSonya.water_ml).toBe(1350);
    expect(sumAnzhela.meals.length).toBe(0);
    expect(sumAnzhela.water_ml).toBe(0);
    expect(sumAnya.meals.length).toBe(0);
    expect(sumAnya.water_ml).toBe(0);

    // Input validation
    const badText = await fetch(`${base}/api/analyze/text`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: uValerii.cookie },
      body: JSON.stringify({ text: "" }),
    });
    expect(badText.status).toBe(400);

    const noPhoto = await fetch(`${base}/api/analyze/photo`, {
      method: "POST",
      headers: { cookie: uValerii.cookie },
    });
    expect(noPhoto.status).toBe(400);

    // Fast recalc without photo
    const recalcRes = await fetch(`${base}/api/analyze/recalc`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: uValerii.cookie },
      body: JSON.stringify({
        correction: "сыра всего 10 г, жарил без масла",
        items: [
          { name: "Яйца куриные", grams: 130, per_100g: { kcal: 157, protein_g: 12.7, fat_g: 11.5, carbs_g: 0.7, fiber_g: 0 }, source: "catalog" },
          { name: "Сыр моцарелла", grams: 35, per_100g: { kcal: 285, protein_g: 22, fat_g: 21, carbs_g: 2, fiber_g: 0 }, source: "catalog" },
          { name: "Масло растительное", grams: 5, per_100g: { kcal: 899, protein_g: 0, fat_g: 99.9, carbs_g: 0, fiber_g: 0 }, source: "catalog" },
        ],
      }),
    });
    expect(recalcRes.ok).toBe(true);
    const recalcJson = (await recalcRes.json()) as { items: Array<{ name: string; grams: number }> };
    expect(recalcJson.items.find((i) => /сыр/i.test(i.name))?.grams).toBe(10);
    expect(recalcJson.items.some((i) => /масло/i.test(i.name))).toBe(false);

    // Workouts module OFF -> 403 block BEFORE OpenRouter
    await fetch(`${base}/api/settings`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: uAnya.cookie },
      body: JSON.stringify({ module_workouts: false }),
    });
    const blockedPlan = await fetch(`${base}/api/coach/plan`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: uAnya.cookie },
      body: JSON.stringify({}),
    });
    expect(blockedPlan.status).toBe(403);
    // Restore module_workouts for Anya
    await fetch(`${base}/api/settings`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: uAnya.cookie },
      body: JSON.stringify({ module_workouts: true }),
    });

    // Workouts plan generation succeeds for Valerii (walking_only)
    const planRes = await fetch(`${base}/api/coach/plan`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: uValerii.cookie },
      body: JSON.stringify({}),
    });
    expect(planRes.ok).toBe(true);
    const planJson = (await planRes.json()) as { plan: { days: Array<{ sessions: Array<{ kind: string }> }> } };
    expect(planJson.plan.days).toHaveLength(7);
    expect(planJson.plan.days.every((d) => d.sessions.every((s) => s.kind !== "strength"))).toBe(true);

    // Medical confirmation guard: without confirmed: true -> 400
    const unconfirmedMed = await fetch(`${base}/api/medical/markers`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: uValerii.cookie },
      body: JSON.stringify({
        markers: [{ name: "Ферритин", value: "42", unit: "мкг/л", measured_at: testDate, status: "normal" }],
      }),
    });
    expect(unconfirmedMed.status).toBe(400);

    const confirmedMed = await fetch(`${base}/api/medical/markers`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: uValerii.cookie },
      body: JSON.stringify({
        confirmed: true,
        markers: [{ name: "Ферритин", value: "42", unit: "мкг/л", measured_at: testDate, status: "normal" }],
      }),
    });
    expect(confirmedMed.ok).toBe(true);
    const medJson = (await confirmedMed.json()) as { markers: Array<{ id: number; name: string }> };
    const createdId = medJson.markers.find((m) => m.name === "Ферритин")?.id;
    expect(createdId).toBeTruthy();

    // Another user cannot see or delete Valerii's medical marker
    const sonyaMed = (await fetch(`${base}/api/medical/markers`, { headers: { cookie: uSonya.cookie } }).then((r) => r.json())) as {
      markers: unknown[];
    };
    expect(sonyaMed.markers).toEqual([]);
    const crossDel = await fetch(`${base}/api/medical/markers?id=${createdId}`, {
      method: "DELETE",
      headers: { cookie: uSonya.cookie },
    });
    expect(crossDel.status).toBe(404);
    await fetch(`${base}/api/medical/markers?id=${createdId}`, {
      method: "DELETE",
      headers: { cookie: uValerii.cookie },
    });

    // Scoped range delete removes only Valerii's testDate
    const delRange = await fetch(`${base}/api/data/range?from=${testDate}&to=${testDate}`, {
      method: "DELETE",
      headers: { cookie: uValerii.cookie },
    });
    expect(delRange.ok).toBe(true);
    const sonyaAfter = (await fetch(`${base}/api/summary?date=${testDate}`, { headers: { cookie: uSonya.cookie } }).then((r) => r.json())) as {
      water_ml: number;
    };
    expect(sonyaAfter.water_ml).toBe(1350);

    // Clean up Sonya's testDate too
    await fetch(`${base}/api/data/range?from=${testDate}&to=${testDate}`, {
      method: "DELETE",
      headers: { cookie: uSonya.cookie },
    });
  });
});
