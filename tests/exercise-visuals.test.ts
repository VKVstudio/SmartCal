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
import {
  UI_VISUAL_MEN_MAP,
  UI_VISUAL_WOMEN_MAP,
  getUiVisual,
  type UiVisualKey,
} from "../shared/visuals";

describe("exercise sex-aware visuals", () => {
  it("maps male profiles to women fitness photos and female profiles to men fitness photos", () => {
    const squat = findExerciseById("gym_barbell_squat");
    expect(squat).toBeDefined();
    expect(getExerciseImage(squat!, "male")).toBe("/visuals/fit-w/gym-barbell-squat.webp");
    expect(getExerciseImage(squat!, "female")).toBe("/visuals/fit-m/gym-barbell-squat.webp");
    expect(getExerciseImage(squat!, null)).toBe(squat!.image);
  });

  it("falls back to default diagram or sex-aware venue visual when no exercise photo override exists", () => {
    const wallPushup = findExerciseById("wall_pushup");
    expect(wallPushup).toBeDefined();
    expect(getExerciseImage(wallPushup!, "male", 0)).toBe("/visuals/fit-w/wall-pushup.webp");
    expect(getExerciseImage(wallPushup!, "male", 1)).toBe("/visuals/fit-w/wall-pushup-2.webp");
    expect(getExerciseImage(wallPushup!, "male", 2)).toBe("/visuals/fit-w/wall-pushup-3.webp");
    expect(getExerciseImage(wallPushup!, "male", 3)).toBe("/visuals/fit-w/wall-pushup-4.webp");
    expect(getExerciseImage(wallPushup!, "female", 0)).toBe("/visuals/fit-m/wall-pushup.webp");
    expect(getExerciseImage(wallPushup!, "female", 1)).toBe("/visuals/fit-m/wall-pushup-2.webp");
    expect(getExerciseImage(wallPushup!, null)).toBe(wallPushup!.image);

    const breathExhale = findExerciseById("breath_exhale_long");
    expect(breathExhale).toBeDefined();
    expect(getExerciseImage(breathExhale!, "male", 0)).toBe("/visuals/fit-w/breath-box-calm.webp");
    expect(getExerciseImage(breathExhale!, "male", 3)).toBe("/visuals/fit-w/breath-box-calm-4.webp");

    const armsSuperset = findExerciseById("gym_arms_superset");
    expect(armsSuperset).toBeDefined();
    expect(getExerciseImage(armsSuperset!, "male", 0)).toBe("/visuals/fit-w/workout-gym.webp");
    expect(getExerciseImage(armsSuperset!, "female", 0)).toBe("/visuals/fit-m/workout-gym.webp");
    expect(getExerciseImage(armsSuperset!, null)).toBe(armsSuperset!.image);

    const chestRow = findExerciseById("gym_chest_supported_row");
    expect(chestRow).toBeDefined();
    expect(getExerciseImage(chestRow!, "male", 0)).toBe("/visuals/fit-w/workout-gym.webp");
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

describe("UI gender-aware visuals", () => {
  it("points every UI banner/placeholder map URL to an existing WebP asset in public/", () => {
    const keys = Object.keys(UI_VISUAL_WOMEN_MAP) as UiVisualKey[];
    expect(keys.length).toBe(11);
    expect(Object.keys(UI_VISUAL_MEN_MAP).length).toBe(11);

    for (const key of keys) {
      for (const [label, map] of [
        ["women", UI_VISUAL_WOMEN_MAP],
        ["men", UI_VISUAL_MEN_MAP],
      ] as const) {
        const urls = map[key];
        expect(urls.length, `empty UI variant list for ${label}/${key}`).toBeGreaterThan(0);
        for (const url of urls) {
          expect(url.endsWith(".webp"), `expected .webp for ${label}/${key}: ${url}`).toBe(true);
          const diskPath = resolve(process.cwd(), "public", url.replace(/^\/+/, ""));
          expect(existsSync(diskPath), `missing UI asset for ${label}/${key}: ${diskPath}`).toBe(true);
        }
      }
    }
  });

  it("routes male -> fit-w, female -> fit-m, null -> neutral and rotates deterministically by seed", () => {
    expect(getUiVisual("empty-plate", "male", 0)).toBe("/visuals/fit-w/empty-plate.webp");
    expect(getUiVisual("empty-plate", "male", 1)).toBe("/visuals/fit-w/empty-plate-2.webp");
    expect(getUiVisual("empty-plate", "male", 2)).toBe("/visuals/fit-w/empty-plate-3.webp");
    expect(getUiVisual("empty-plate", "male", 3)).toBe("/visuals/fit-w/empty-plate.webp");

    expect(getUiVisual("goal-health", "female", 0)).toBe("/visuals/fit-m/goal-health.webp");
    expect(getUiVisual("goal-health", "female", 1)).toBe("/visuals/fit-m/goal-health-2.webp");
    expect(getUiVisual("goal-health", "female", 2)).toBe("/visuals/fit-m/goal-health.webp");

    expect(getUiVisual("workout-home", "female", 0)).toBe("/visuals/fit-m/workout-home.webp");
    expect(getUiVisual("workout-home", "female", 1)).toBe("/visuals/fit-m/workout-home-2.webp");

    expect(getUiVisual("empty-progress", null, 1)).toBe("/visuals/empty-progress.webp");
    expect(getUiVisual("goal-lose", undefined, 2)).toBe("/visuals/goal-lose.webp");
  });

  it("routes outdoor walking exercises (walk_calm_30) to sex-aware workout-outdoor photos via getExerciseImage", () => {
    const walk = findExerciseById("walk_calm_30");
    expect(walk).toBeDefined();
    expect(getExerciseImage(walk!, "male", 0)).toBe("/visuals/fit-w/workout-outdoor.webp");
    expect(getExerciseImage(walk!, "male", 1)).toBe("/visuals/fit-w/workout-outdoor-2.webp");
    expect(getExerciseImage(walk!, "male", 2)).toBe("/visuals/fit-w/workout-outdoor-3.webp");
    expect(getExerciseImage(walk!, "female", 0)).toBe("/visuals/fit-m/workout-outdoor.webp");
    expect(getExerciseImage(walk!, "female", 1)).toBe("/visuals/fit-m/workout-outdoor-2.webp");
    expect(getExerciseImage(walk!, "female", 2)).toBe("/visuals/fit-m/workout-outdoor-3.webp");
    expect(getExerciseImage(walk!, null, 0)).toBe("/visuals/workout-outdoor.webp");
  });
});
