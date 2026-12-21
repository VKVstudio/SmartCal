import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  EXERCISE_PHOTO_MEN_MAP,
  EXERCISE_PHOTO_WOMEN_MAP,
  findExerciseById,
  getExerciseImage,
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
    const seatedCurl = findExerciseById("gym_leg_curl_seated");
    expect(seatedCurl).toBeDefined();
    expect(getExerciseImage(seatedCurl!, "male")).toBe(seatedCurl!.image);
    expect(getExerciseImage(seatedCurl!, "female")).toBe(seatedCurl!.image);

    const latPulldown = findExerciseById("gym_lat_pulldown");
    expect(latPulldown).toBeDefined();
    expect(getExerciseImage(latPulldown!, "male")).toBe(latPulldown!.image);
    expect(getExerciseImage(latPulldown!, "female")).toBe("/visuals/fit-m/gym-lat-pulldown.webp");
  });

  it("points every photo map URL to an existing WebP asset in public/", () => {
    const allEntries = [
      ...Object.entries(EXERCISE_PHOTO_WOMEN_MAP),
      ...Object.entries(EXERCISE_PHOTO_MEN_MAP),
    ];
    expect(allEntries.length).toBeGreaterThan(0);

    for (const [exerciseId, url] of allEntries) {
      expect(findExerciseById(exerciseId), `unknown exercise id: ${exerciseId}`).toBeDefined();
      expect(url.endsWith(".webp"), `expected .webp for ${exerciseId}: ${url}`).toBe(true);
      const diskPath = resolve(process.cwd(), "public", url.replace(/^\/+/, ""));
      expect(existsSync(diskPath), `missing asset for ${exerciseId}: ${diskPath}`).toBe(true);
    }
  });
});
