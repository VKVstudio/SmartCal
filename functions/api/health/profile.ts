import type { Equipment, FitnessLevel, PreferredPace, TrainingFocus } from "../../../shared/types";
import { json, withUser } from "../../lib/handler";
import { readJson } from "../../lib/http";
import { getHealthProfile, saveHealthProfile } from "../../lib/store";
import { sanitizeText } from "../../lib/validate";

const LEVELS: FitnessLevel[] = ["beginner", "intermediate", "advanced"];
const EQUIPMENT: Equipment[] = ["walking_only", "home_bodyweight", "home_gear", "gym", "home"];
const PACES: PreferredPace[] = ["gentle", "moderate", "steady"];
const FOCUSES: TrainingFocus[] = [
  "full_body",
  "glutes_legs",
  "chest_arms",
  "back_posture",
  "core_fatloss",
  "martial_arts",
];

export const onRequestGet = withUser(async ({ env, user }) => {
  return json({ profile: await getHealthProfile(env.DB, user.id) });
});

export const onRequestPut = withUser(async ({ request, env, user }) => {
  const body = await readJson<Record<string, unknown>>(request);
  const current = await getHealthProfile(env.DB, user.id);
  const profile = await saveHealthProfile(env.DB, user.id, {
    fitness_level: LEVELS.includes(body.fitness_level as FitnessLevel)
      ? (body.fitness_level as FitnessLevel)
      : current.fitness_level,
    injuries: sanitizeText(body.injuries ?? current.injuries, 300),
    constraints_notes: sanitizeText(body.constraints_notes ?? current.constraints_notes, 400),
    equipment: EQUIPMENT.includes(body.equipment as Equipment) ? (body.equipment as Equipment) : current.equipment,
    preferred_pace: PACES.includes(body.preferred_pace as PreferredPace)
      ? (body.preferred_pace as PreferredPace)
      : current.preferred_pace,
    training_focus: FOCUSES.includes(body.training_focus as TrainingFocus)
      ? (body.training_focus as TrainingFocus)
      : (current.training_focus || "full_body"),
    medical_notes: sanitizeText(body.medical_notes ?? current.medical_notes, 1500),
    dietary_notes: sanitizeText(body.dietary_notes ?? current.dietary_notes, 400),
    allergies: sanitizeText(body.allergies ?? current.allergies, 300),
    disliked_foods: sanitizeText(body.disliked_foods ?? current.disliked_foods, 300),
    favorite_foods: sanitizeText(body.favorite_foods ?? current.favorite_foods, 300),
    preferred_cuisines: sanitizeText(body.preferred_cuisines ?? current.preferred_cuisines, 240),
    medical_conditions: sanitizeText(body.medical_conditions ?? current.medical_conditions, 1500),
    delete_lab_source: body.delete_lab_source == null ? current.delete_lab_source : Boolean(body.delete_lab_source),
    updated_at: current.updated_at,
  });
  await env.DB.prepare("DELETE FROM coach_cache WHERE user_id = ?").bind(user.id).run().catch(() => {});
  return json({ profile });
});
