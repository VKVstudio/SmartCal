import { findExerciseById } from "../../../shared/exercises";
import { isIsoDate } from "../../../shared/nutrition";
import type { WorkoutPlanPayload } from "../../../shared/types";
import { json, withUser } from "../../lib/handler";
import { HttpError, readJson } from "../../lib/http";
import { getWorkoutPlan } from "../../lib/store";

export const onRequestPost = withUser(async ({ request, env, user }) => {
  const body = await readJson<{
    week_start?: string;
    day_index?: number;
    item_id?: string;
    new_exercise_id?: string;
  }>(request);

  if (!body.week_start || !isIsoDate(body.week_start)) {
    throw new HttpError("Некорректная дата недели", 400);
  }
  const dayIndex = Number(body.day_index);
  if (!Number.isInteger(dayIndex) || dayIndex < 0 || dayIndex > 6) {
    throw new HttpError("Некорректный день", 400);
  }
  const newEx = findExerciseById(body.new_exercise_id);
  if (!newEx) throw new HttpError("Упражнение не найдено", 404);

  const row = await env.DB.prepare("SELECT id, plan_json FROM workout_plans WHERE user_id = ? AND week_start = ?")
    .bind(user.id, body.week_start)
    .first<{ id: number; plan_json: string }>();
  if (!row) throw new HttpError("План не найден", 404);

  const plan = JSON.parse(row.plan_json) as WorkoutPlanPayload;
  const day = plan.days[dayIndex];
  if (!day) throw new HttpError("День не найден", 404);

  const idx = day.sessions.findIndex((s, i) => (s.id || `d${dayIndex}-${s.key || `s${i}`}`) === body.item_id);
  if (idx < 0) throw new HttpError("Позиция не найдена", 404);

  day.sessions[idx] = {
    ...day.sessions[idx],
    exercise_id: newEx.id,
    title: newEx.title,
    kind: newEx.kind,
    duration_min: newEx.defaultDurationMin,
    notes: `${newEx.params.sets}, ${newEx.params.reps}. ${newEx.breathing}`.slice(0, 220),
    breathing_plan: newEx.breathingPlan ?? null,
  };

  await env.DB.prepare("UPDATE workout_plans SET plan_json = ? WHERE id = ? AND user_id = ?")
    .bind(JSON.stringify(plan), row.id, user.id)
    .run();

  const updatedSession = day.sessions[idx];
  if (day.date && updatedSession.key) {
    await env.DB.prepare(
      "UPDATE workout_logs SET title = ?, kind = ?, duration_min = ?, notes = ? WHERE user_id = ? AND date = ? AND session_key = ?",
    )
      .bind(
        updatedSession.title,
        updatedSession.kind,
        updatedSession.duration_min,
        updatedSession.notes,
        user.id,
        day.date,
        updatedSession.key,
      )
      .run()
      .catch(() => {});
  }
  await env.DB.prepare("DELETE FROM coach_cache WHERE user_id = ?").bind(user.id).run().catch(() => {});

  return json({ ok: true, plan: await getWorkoutPlan(env.DB, user.id, body.week_start) });
});
