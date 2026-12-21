import type { MarkerStatus, MedicalMarker } from "../../../shared/types";
import { json, withUser } from "../../lib/handler";
import { HttpError, readJson } from "../../lib/http";
import { deleteMedicalMarker, getMedicalMarkers, saveMedicalMarkers, userToday } from "../../lib/store";
import { asPositiveId } from "../../lib/validate";

const ALLOWED_STATUS: MarkerStatus[] = ["normal", "low", "high", "attention"];

export const onRequestGet = withUser(async ({ env, user }) => {
  return json({ markers: await getMedicalMarkers(env.DB, user.id) });
});

export const onRequestPost = withUser(async ({ request, env, user }) => {
  const body = await readJson<{ markers?: MedicalMarker[]; confirmed?: boolean }>(request);
  if (body.confirmed !== true) {
    throw new HttpError("Подтвердите сохранение показателей после проверки таблицы", 400);
  }
  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  const rows = (Array.isArray(body.markers) ? body.markers : [])
    .slice(0, 50)
    .map((m): MedicalMarker => ({
      name: String(m.name || "").trim().slice(0, 80),
      value: String(m.value || "").trim().slice(0, 40),
      unit: String(m.unit || "").trim().slice(0, 24),
      measured_at: typeof m.measured_at === "string" && /^\d{4}-\d{2}-\d{2}$/.test(m.measured_at) ? m.measured_at : today,
      reference_range: String(m.reference_range || "").trim().slice(0, 40),
      status: ALLOWED_STATUS.includes(m.status) ? m.status : "normal",
      confirmed: true,
    }))
    .filter((m) => m.name && m.value);

  if (!rows.length) throw new HttpError("Добавьте хотя бы один показатель", 400);
  const saved = await saveMedicalMarkers(env.DB, user.id, rows);
  await env.DB.prepare("DELETE FROM coach_cache WHERE user_id = ?").bind(user.id).run().catch(() => {});
  return json({ markers: saved });
});

export const onRequestDelete = withUser(async ({ request, env, user }) => {
  const id = asPositiveId(new URL(request.url).searchParams.get("id") ?? undefined);
  await deleteMedicalMarker(env.DB, user.id, id);
  await env.DB.prepare("DELETE FROM coach_cache WHERE user_id = ?").bind(user.id).run().catch(() => {});
  return json({ ok: true, markers: await getMedicalMarkers(env.DB, user.id) });
});
