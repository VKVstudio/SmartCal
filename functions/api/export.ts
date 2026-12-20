import { json, withUser } from "../lib/handler";
import { exportUserData } from "../lib/store";

export const onRequestGet = withUser(async ({ request, env, user }) => {
  const url = new URL(request.url);
  const format = url.searchParams.get("format") || "json";
  const data = await exportUserData(env.DB, user.id);
  if (format === "csv") {
    const lines = ["date,meal_type,name,grams,kcal,protein_g,fat_g,carbs_g"];
    const meals = data.meals as Array<{ id: number; date: string; meal_type: string }>;
    const items = data.meal_items as Array<{
      meal_id: number;
      name: string;
      grams: number;
      kcal: number;
      protein_g: number;
      fat_g: number;
      carbs_g: number;
    }>;
    const mealMap = new Map(meals.map((m) => [m.id, m]));
    for (const item of items) {
      const meal = mealMap.get(item.meal_id);
      if (!meal) continue;
      lines.push(
        [meal.date, meal.meal_type, csv(item.name), item.grams, item.kcal, item.protein_g, item.fat_g, item.carbs_g].join(","),
      );
    }
    return new Response(lines.join("\n"), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": "attachment; filename=smartcal.csv",
      },
    });
  }
  return json({ exported_at: new Date().toISOString(), user: { id: user.id, username: user.username }, ...data });
});

function csv(value: string): string {
  // Neutralize spreadsheet formula injection (CWE-1236)
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\n\r]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}
