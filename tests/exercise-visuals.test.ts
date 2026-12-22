import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  EXERCISE_PHOTO_MEN_MAP,
  EXERCISE_PHOTO_WOMEN_MAP,
  findExerciseById,
  getExerciseImage,
  getExerciseImages,
} from "../shared/exercises";

describe("exercise sex-aware visuals", () => {
  it("maps male profiles to women fitness photos and female profiles to men fitness photos", () => {
    const squat = findExerciseById("gym_barbell_squat");
    expect(squat).toBeDefined();
    expect(getExerciseImage(squat!, "male")).toBe("/visuals/fit-w/gym-barbell-squat.webp");
    expect(getExerciseImage(squat!, "female")).toBe("/visuals/fit-m/gym-barbell-squat.webp");
    expect(getExerciseImage(squat!, null)).toBe(squat!.image);
  });

  it("falls back to default diagram/venue visual when no photo override exists", () => {
    const armsSuperset = findExerciseById("gym_arms_superset");
    expect(armsSuperset).toBeDefined();
    expect(getExerciseImage(armsSuperset!, "male")).toBe(armsSuperset!.image);
    expect(getExerciseImage(armsSuperset!, "female")).toBe(armsSuperset!.image);

    const chestRow = findExerciseById("gym_chest_supported_row");
    expect(chestRow).toBeDefined();
    expect(getExerciseImage(chestRow!, "male")).toBe(chestRow!.image);
    expect(getExerciseImage(chestRow!, "female", 0)).toBe("/visuals/fit-m/gym-chest-supported-row.webp");

    const facePull = findExerciseById("gym_face_pull");
    expect(facePull).toBeDefined();
    expect(getExerciseImage(facePull!, "female")).toBe(facePull!.image);
    expect(getExerciseImage(facePull!, "male", 0)).toBe("/visuals/fit-w/gym-face-pull.webp");
  });

  it("deterministically picks distinct variants when variantSeed is provided", () => {
    const latPulldown = findExerciseById("gym_lat_pulldown");
    expect(latPulldown).toBeDefined();
    expect(getExerciseImages("gym_lat_pulldown", "male")).toEqual([
      "/visuals/fit-w/gym-lat-pulldown.webp",
      "/visuals/fit-w/gym-lat-pulldown-2.webp",
      "/visuals/fit-w/gym-lat-pulldown-3.webp",
    ]);
    expect(getExerciseImage(latPulldown!, "male", 0)).toBe("/visuals/fit-w/gym-lat-pulldown.webp");
    expect(getExerciseImage(latPulldown!, "male", 1)).toBe("/visuals/fit-w/gym-lat-pulldown-2.webp");
    expect(getExerciseImage(latPulldown!, "male", 2)).toBe("/visuals/fit-w/gym-lat-pulldown-3.webp");
    expect(getExerciseImage(latPulldown!, "male", 3)).toBe("/visuals/fit-w/gym-lat-pulldown.webp");

    const gobletSquat = findExerciseById("gym_goblet_squat");
    expect(gobletSquat).toBeDefined();
    expect(getExerciseImages("gym_goblet_squat", "female")).toEqual([
      "/visuals/fit-m/gym-goblet-squat.webp",
      "/visuals/fit-m/gym-goblet-squat-2.webp",
      "/visuals/fit-m/gym-goblet-squat-3.webp",
    ]);
    expect(getExerciseImage(gobletSquat!, "female", 0)).toBe("/visuals/fit-m/gym-goblet-squat.webp");
    expect(getExerciseImage(gobletSquat!, "female", 1)).toBe("/visuals/fit-m/gym-goblet-squat-2.webp");
    expect(getExerciseImage(gobletSquat!, "female", 2)).toBe("/visuals/fit-m/gym-goblet-squat-3.webp");

    expect(getExerciseImages("gym_arms_superset", "male")).toEqual([]);
    expect(getExerciseImages("gym_lat_pulldown", null)).toEqual([]);
  });

  it("points every photo map URL to an existing WebP asset in public/", () => {
    const allEntries = [
      ...Object.entries(EXERCISE_PHOTO_WOMEN_MAP),
      ...Object.entries(EXERCISE_PHOTO_MEN_MAP),
    ];
    expect(allEntries.length).toBeGreaterThan(0);

    for (const [exerciseId, value] of allEntries) {
      expect(findExerciseById(exerciseId), `unknown exercise id: ${exerciseId}`).toBeDefined();
      const urls = typeof value === "string" ? [value] : value;
      expect(urls.length, `empty variant list for ${exerciseId}`).toBeGreaterThan(0);
      for (const url of urls) {
        expect(url.endsWith(".webp"), `expected .webp for ${exerciseId}: ${url}`).toBe(true);
        const diskPath = resolve(process.cwd(), "public", url.replace(/^\/+/, ""));
        expect(existsSync(diskPath), `missing asset for ${exerciseId}: ${diskPath}`).toBe(true);
      }
    }
  });
});
