import type { CyclePhase } from "../../shared/types";
import { json, withUser } from "../lib/handler";
import { readJson } from "../lib/http";
import { getCycleLog, saveCycleLog, userToday } from "../lib/store";
import { requireDate, sanitizeText } from "../lib/validate";

const PHASES: CyclePhase[] = ["menstrual", "follicular", "ovulation", "luteal", "unknown"];

export const onRequestGet = withUser(async ({ request, env, user }) => {
  const url = new URL(request.url);
  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  const date = requireDate(url.searchParams.get("date"), today);
  return json({ date, cycle: await getCycleLog(env.DB, user.id, date) });
});

export const onRequestPost = withUser(async ({ request, env, user }) => {
  const body = await readJson<{ date?: string; phase?: string; symptoms?: string; notes?: string }>(request);
  const today = await userToday(env.DB, user.id, env.APP_TIMEZONE || "Asia/Yerevan");
  const date = requireDate(body.date, today);
  const phase: CyclePhase = PHASES.includes(body.phase as CyclePhase) ? (body.phase as CyclePhase) : "unknown";
  const saved = await saveCycleLog(env.DB, user.id, {
    date,
    phase,
    symptoms: sanitizeText(body.symptoms, 200),
    notes: sanitizeText(body.notes, 300),
  });
  return json({ cycle: saved });
});
