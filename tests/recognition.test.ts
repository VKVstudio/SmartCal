import { describe, expect, it } from "vitest";
import { parseRecognition, recognitionLooksValid } from "../shared/recognition";
import { remainingTotals, scaleItem, sumItems } from "../shared/nutrition";

describe("recognition schema", () => {
  it("parses fenced JSON and recomputes totals", () => {
    const raw = "```json\n{\"items\":[{\"name\":\"Борщ\",\"grams\":350,\"kcal\":175,\"protein_g\":9,\"fat_g\":7,\"carbs_g\":18,\"confidence\":0.8}],\"total\":{\"kcal\":1,\"protein_g\":1,\"fat_g\":1,\"carbs_g\":1}}\n```";
    const parsed = parseRecognition(raw);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0].name).toBe("Борщ");
    expect(parsed.total.kcal).toBe(parsed.items[0].kcal);
    expect(recognitionLooksValid(parsed)).toBe(true);
  });

  it("rejects empty names", () => {
    const parsed = parseRecognition({ items: [{ name: "", grams: 10, kcal: 10, protein_g: 1, fat_g: 1, carbs_g: 1, confidence: 2 }] });
    expect(parsed.items).toHaveLength(0);
  });
});

describe("nutrition math", () => {
  it("sums and scales portions", () => {
    const totals = sumItems([
      { kcal: 100, protein_g: 10, fat_g: 2, carbs_g: 8 },
      { kcal: 50, protein_g: 1, fat_g: 1, carbs_g: 9 },
    ]);
    expect(totals.kcal).toBe(150);
    const scaled = scaleItem({ grams: 100, kcal: 200, protein_g: 10, fat_g: 8, carbs_g: 20 }, 50);
    expect(scaled.kcal).toBe(100);
    expect(remainingTotals({ kcal: 1950, protein_g: 150, fat_g: 65, carbs_g: 190 }, totals).kcal).toBe(1800);
  });
});
