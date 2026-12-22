export type UiVisualKey =
  | "empty-plate"
  | "empty-progress"
  | "empty-workouts"
  | "goal-lose"
  | "goal-maintain"
  | "goal-gain"
  | "goal-health"
  | "workout-gym"
  | "workout-home"
  | "workout-outdoor"
  | "workout-recovery";

export const UI_VISUAL_WOMEN_MAP: Record<UiVisualKey, readonly string[]> = {
  "empty-plate": [
    "/visuals/fit-w/empty-plate.webp",
    "/visuals/fit-w/empty-plate-2.webp",
    "/visuals/fit-w/empty-plate-3.webp",
  ],
  "empty-progress": [
    "/visuals/fit-w/empty-progress.webp",
    "/visuals/fit-w/empty-progress-2.webp",
    "/visuals/fit-w/empty-progress-3.webp",
  ],
  "empty-workouts": [
    "/visuals/fit-w/empty-workouts.webp",
    "/visuals/fit-w/empty-workouts-2.webp",
    "/visuals/fit-w/empty-workouts-3.webp",
  ],
  "goal-lose": [
    "/visuals/fit-w/goal-lose.webp",
    "/visuals/fit-w/goal-lose-2.webp",
    "/visuals/fit-w/goal-lose-3.webp",
  ],
  "goal-maintain": [
    "/visuals/fit-w/goal-maintain.webp",
    "/visuals/fit-w/goal-maintain-2.webp",
    "/visuals/fit-w/goal-maintain-3.webp",
  ],
  "goal-gain": [
    "/visuals/fit-w/goal-gain.webp",
    "/visuals/fit-w/goal-gain-2.webp",
    "/visuals/fit-w/goal-gain-3.webp",
  ],
  "goal-health": [
    "/visuals/fit-w/goal-health.webp",
    "/visuals/fit-w/goal-health-2.webp",
    "/visuals/fit-w/goal-health-3.webp",
  ],
  "workout-gym": [
    "/visuals/fit-w/workout-gym.webp",
    "/visuals/fit-w/workout-gym-2.webp",
    "/visuals/fit-w/workout-gym-3.webp",
  ],
  "workout-home": [
    "/visuals/fit-w/workout-home.webp",
    "/visuals/fit-w/workout-home-2.webp",
    "/visuals/fit-w/workout-home-3.webp",
  ],
  "workout-outdoor": [
    "/visuals/fit-w/workout-outdoor.webp",
    "/visuals/fit-w/workout-outdoor-2.webp",
    "/visuals/fit-w/workout-outdoor-3.webp",
  ],
  "workout-recovery": [
    "/visuals/fit-w/workout-recovery.webp",
    "/visuals/fit-w/workout-recovery-2.webp",
    "/visuals/fit-w/workout-recovery-3.webp",
  ],
};

export const UI_VISUAL_MEN_MAP: Record<UiVisualKey, readonly string[]> = {
  "empty-plate": [
    "/visuals/fit-m/empty-plate.webp",
    "/visuals/fit-m/empty-plate-2.webp",
    "/visuals/fit-m/empty-plate-3.webp",
  ],
  "empty-progress": [
    "/visuals/fit-m/empty-progress.webp",
    "/visuals/fit-m/empty-progress-2.webp",
    "/visuals/fit-m/empty-progress-3.webp",
  ],
  "empty-workouts": [
    "/visuals/fit-m/empty-workouts.webp",
    "/visuals/fit-m/empty-workouts-2.webp",
    "/visuals/fit-m/empty-workouts-3.webp",
  ],
  "goal-lose": [
    "/visuals/fit-m/goal-lose.webp",
    "/visuals/fit-m/goal-lose-2.webp",
    "/visuals/fit-m/goal-lose-3.webp",
  ],
  "goal-maintain": [
    "/visuals/fit-m/goal-maintain.webp",
    "/visuals/fit-m/goal-maintain-2.webp",
    "/visuals/fit-m/goal-maintain-3.webp",
  ],
  "goal-gain": [
    "/visuals/fit-m/goal-gain.webp",
    "/visuals/fit-m/goal-gain-2.webp",
    "/visuals/fit-m/goal-gain-3.webp",
  ],
  "goal-health": [
    "/visuals/fit-m/goal-health.webp",
    "/visuals/fit-m/goal-health-2.webp",
  ],
  "workout-gym": [
    "/visuals/fit-m/workout-gym.webp",
    "/visuals/fit-m/workout-gym-2.webp",
    "/visuals/fit-m/workout-gym-3.webp",
  ],
  "workout-home": [
    "/visuals/fit-m/workout-home.webp",
    "/visuals/fit-m/workout-home-2.webp",
  ],
  "workout-outdoor": [
    "/visuals/fit-m/workout-outdoor.webp",
    "/visuals/fit-m/workout-outdoor-2.webp",
    "/visuals/fit-m/workout-outdoor-3.webp",
  ],
  "workout-recovery": [
    "/visuals/fit-m/workout-recovery.webp",
    "/visuals/fit-m/workout-recovery-2.webp",
    "/visuals/fit-m/workout-recovery-3.webp",
  ],
};

/** Returns a sex-aware UI banner/placeholder URL with deterministic variant selection when `variantSeed` is provided. */
export function getUiVisual(key: UiVisualKey, userSex?: string | null, variantSeed?: number): string {
  const arr =
    userSex === "male"
      ? UI_VISUAL_WOMEN_MAP[key]
      : userSex === "female"
        ? UI_VISUAL_MEN_MAP[key]
        : undefined;
  if (!arr || arr.length === 0) return `/visuals/${key}.webp`;
  const idx =
    variantSeed != null && Number.isFinite(variantSeed)
      ? Math.abs(Math.floor(variantSeed)) % arr.length
      : Math.floor(Math.random() * arr.length);
  return arr[idx];
}
