import { describe, expect, it } from "vitest";
import {
  PHOTO_REJECT_NOT_FOOD,
  PHOTO_REJECT_UNREADABLE,
  applyPhotoOutcome,
  canSavePhotoDraft,
  collectImagePayloads,
} from "../shared/photo";

const plateItem = {
  name: "Борщ",
  grams: 350,
  kcal: 175,
  protein_g: 9,
  fat_g: 7,
  carbs_g: 18,
  confidence: 0.8,
};

describe("photo branching", () => {
  it("accepts image and images payloads together", () => {
    expect(collectImagePayloads("data:image/jpeg;base64,aaa", ["data:image/png;base64,bbb"])).toEqual([
      "data:image/jpeg;base64,aaa",
      "data:image/png;base64,bbb",
    ]);
    expect(collectImagePayloads(undefined, ["data:image/webp;base64,ccc"])).toHaveLength(1);
  });

  it("keeps a plate draft for confirmation", () => {
    const result = applyPhotoOutcome({ image_type: "plate", items: [plateItem], meal_guess: "обед" });
    expect(result.image_type).toBe("plate");
    expect(result.reject).toBe(false);
    expect(result.items).toHaveLength(1);
    expect(result.items[0].source).toBe("estimated");
    expect(canSavePhotoDraft(result)).toBe(true);
  });

  it("marks nutrition labels as label source", () => {
    const result = applyPhotoOutcome({
      image_type: "nutrition_label",
      items: [
        {
          name: "Творог 5%",
          grams: 100,
          kcal: 121,
          protein_g: 16,
          fat_g: 5,
          carbs_g: 3,
          fiber_g: 0,
          source: "label",
          per_100g: { kcal: 121, protein_g: 16, fat_g: 5, carbs_g: 3, fiber_g: 0 },
          confidence: 0.95,
        },
      ],
    });
    expect(result.image_type).toBe("nutrition_label");
    expect(result.items[0].source).toBe("label");
    expect(result.items[0].kcal).toBe(121);
    expect(canSavePhotoDraft(result)).toBe(true);
  });

  it("marks packaging front as estimated and adds a label hint", () => {
    const result = applyPhotoOutcome({
      image_type: "packaging_front",
      items: [{ name: "Orion Choco-Pie", grams: 30, kcal: 140, protein_g: 1.5, fat_g: 5, carbs_g: 20, confidence: 0.6 }],
    });
    expect(result.image_type).toBe("packaging_front");
    expect(["estimated", "catalog"]).toContain(result.items[0].source);
    expect(`${result.notes} ${result.items[0].notes}`).toMatch(/этикетк/i);
    expect(canSavePhotoDraft(result)).toBe(true);
  });

  it("extracts receipt items into an editable draft", () => {
    const result = applyPhotoOutcome({
      image_type: "receipt_or_screen",
      items: [
        { name: "Хинкали", grams: 160, kcal: 352, protein_g: 16, fat_g: 14.4, carbs_g: 38.4, confidence: 0.7 },
        { name: "Лаваш", grams: 50, kcal: 138, protein_g: 4.5, fat_g: 0.6, carbs_g: 28, confidence: 0.7 },
      ],
    });
    expect(result.image_type).toBe("receipt_or_screen");
    expect(result.items).toHaveLength(2);
    expect(result.needs_clarification).toBe(true);
    expect(canSavePhotoDraft(result)).toBe(true);
  });

  it("rejects unreadable and not_food photos without inventing a diary draft", () => {
    const unreadable = applyPhotoOutcome({
      image_type: "unreadable",
      items: [{ name: "Что-то", grams: 100, kcal: 200, protein_g: 10, fat_g: 10, carbs_g: 10, confidence: 0.2 }],
    });
    expect(unreadable.reject).toBe(true);
    expect(unreadable.items).toHaveLength(0);
    expect(unreadable.reject_message).toBe(PHOTO_REJECT_UNREADABLE);
    expect(canSavePhotoDraft(unreadable)).toBe(false);

    const notFood = applyPhotoOutcome({ image_type: "not_food", items: [], notes: "" });
    expect(notFood.reject).toBe(true);
    expect(notFood.items).toHaveLength(0);
    expect(notFood.reject_message).toBe(PHOTO_REJECT_NOT_FOOD);
    expect(canSavePhotoDraft(notFood)).toBe(false);
  });
});
