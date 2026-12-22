import { describe, expect, it } from "vitest";
import { demoCoachAdvice, demoWorkoutPlan, enforcePlanConstraints, planUserPrompt, type CoachContext } from "../shared/coach";
import { suggestProteinBoosters } from "../shared/foods";
import { analyzeMedicalProfile, formatMedicalGuidanceForPrompt } from "../shared/medical-rules";

const baseProfile = {
  fitness_level: "intermediate" as const,
  injuries: "",
  constraints_notes: "",
  equipment: "home_bodyweight" as const,
  preferred_pace: "moderate" as const,
  medical_notes: "",
  dietary_notes: "",
  allergies: "",
  disliked_foods: "",
  favorite_foods: "",
  preferred_cuisines: "",
  medical_conditions: "",
  delete_lab_source: true,
  updated_at: null,
};

function makeCtx(medicalConditions: string): CoachContext {
  const profile = { ...baseProfile, medical_conditions: medicalConditions };
  const medicalGuidance = analyzeMedicalProfile(medicalConditions);
  return {
    displayName: "Тест",
    weekStart: "2026-12-14",
    kcalTarget: 1800,
    proteinTarget: 120,
    avgKcal: 1700,
    avgProtein: 100,
    weightTrendKg: 0,
    avgSteps: 8000,
    stepsGoalMin: 7000,
    stepsGoalMax: 12000,
    holidayMode: false,
    profile,
    checkin: null,
    recentFoods: [],
    loggedDays: 4,
    medicalFlags: medicalConditions,
    medicalGuidance,
  };
}

describe("anonymized medical safety rules engine", () => {
  it("activates GI, biliary, SIBO/IBS, and joint protection rules for complex digestive + CTD profile", () => {
    const sample = "хронический гастродуоденит, дгр, обострение; джвп, спазм сфинктера одди, билиарный сладж; сибр, срк; дисплазия соединительной ткани, артрит ремиссия";
    const guidance = analyzeMedicalProfile(sample);
    const ids = guidance.profiles.map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining(["upper_gi", "biliary", "sibo_ibs", "ctd_joints"]));
    expect(guidance.flags.gentleGi).toBe(true);
    expect(guidance.flags.avoidHighFodmapDairy).toBe(true);
    expect(guidance.flags.protectJoints).toBe(true);
    expect(guidance.flags.postMealPause).toBe(true);
    expect(guidance.flags.flareMode).toBe(true);

    const advicePrompt = formatMedicalGuidanceForPrompt(guidance, "advice");
    expect(advicePrompt).toMatch(/4[–-]5 раз/);
    expect(advicePrompt).toMatch(/low-FODMAP/);
    expect(advicePrompt).toMatch(/белокочанная капуста/);

    // Protein boosters should avoid standard lactose dairy when SIBO/GI flags are active
    const boosters = suggestProteinBoosters(30, { ...baseProfile, medical_conditions: sample });
    expect(boosters.length).toBeGreaterThan(0);
    expect(boosters.some((b) => /творог|йогурт/i.test(b.name))).toBe(false);

    const advice = demoCoachAdvice({
      ...makeCtx(sample),
      remainingKcal: 400,
      remainingProtein: 30,
      remainingFat: 15,
      remainingCarbs: 35,
    });
    expect(advice).not.toMatch(/творог|йогурт/i);
  });

  it("activates MS no-overheating and hemorrhoids no-Valsalva rules for anonymized neuro + vascular profile", () => {
    const sample = "рассеянный склероз в ремиссии, иммунотерапия; кровоточащий геморрой в периоды обострений";
    const guidance = analyzeMedicalProfile(sample);
    const ids = guidance.profiles.map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining(["ms_neuro", "hemorrhoids"]));
    expect(guidance.flags.noOverheating).toBe(true);
    expect(guidance.flags.noValsalva).toBe(true);

    const advicePrompt = formatMedicalGuidanceForPrompt(guidance, "advice");
    expect(advicePrompt).toMatch(/иммуностимулятор/i);
    expect(advicePrompt).toMatch(/сырая рыба/i);
    expect(advicePrompt).toMatch(/клетчатка/i);

    const ctx = makeCtx(sample);
    const workoutPrompt = planUserPrompt(ctx);
    expect(workoutPrompt).toMatch(/перегрева/i);
    expect(workoutPrompt).toMatch(/Вальсальвы/i);

    // Server post-filter must replace forbidden LLM exercises deterministically
    const unsafePlan = {
      week_start: "2026-12-14",
      title: "Небезопасный план",
      summary: "",
      days: [
        {
          date: "2026-12-14",
          weekday: "пн",
          focus: "Сила",
          sessions: [
            { key: "s1", title: "Тяжёлые приседания со штангой и пресс", kind: "strength" as const, duration_min: 40, notes: "" },
            { key: "s2", title: "ВИИТ табата спринт", kind: "cardio" as const, duration_min: 20, notes: "" },
            { key: "s3", title: "Велотренажёр интенсивный", kind: "cardio" as const, duration_min: 30, notes: "" },
          ],
        },
      ],
    };
    const safe = enforcePlanConstraints(unsafePlan, ctx);
    const titles = safe.days[0].sessions.map((s) => s.title).join(" ");
    expect(titles).not.toMatch(/приседания|штангой|пресс|виит|табата|спринт|велотренажёр/i);

    const demo = demoWorkoutPlan(ctx);
    const demoTitles = demo.days.flatMap((d) => d.sessions).map((s) => s.title).join(" ");
    expect(demoTitles).not.toMatch(/присед|планка|выпады/i);
  });

  it("strips jumps and ballistic stretching for CTD / joint profiles", () => {
    const ctx = makeCtx("дисплазия соединительной ткани, артрит");
    const unsafePlan = {
      week_start: "2026-12-14",
      title: "План",
      summary: "",
      days: [
        {
          date: "2026-12-14",
          weekday: "пн",
          focus: "Актив",
          sessions: [
            { key: "s1", title: "Прыжки берпи и глубокая растяжка на шпагат", kind: "cardio" as const, duration_min: 25, notes: "" },
          ],
        },
      ],
    };
    const safe = enforcePlanConstraints(unsafePlan, ctx);
    expect(safe.days[0].sessions[0].title).not.toMatch(/прыжки|берпи|шпагат/i);
    expect(safe.days[0].sessions[0].notes).toMatch(/стабилизац|амплитуд/i);
  });

  it("allows gym training in calm remission for stage III prolapse hemorrhoids and enforces strict load bans in flare", () => {
    const calm = analyzeMedicalProfile("геморрой 3 стадии, выпадение узлов", "", "", "calm");
    expect(calm.flags.flareMode).toBe(false);
    expect(calm.flags.noValsalva).toBe(false);
    expect(calm.flags.noStraining).toBe(false);
    expect(calm.flags.noAxialLoad).toBe(false);
    expect(calm.flags.noDeepSquatDeadlift).toBe(false);
    expect(calm.flags.noSaddle).toBe(false);
    expect(formatMedicalGuidanceForPrompt(calm, "workout")).toMatch(/без задержки дыхания/i);

    const flare = analyzeMedicalProfile("геморрой 3 стадии, выпадение узлов", "", "", "flare");
    expect(flare.flags.flareMode).toBe(true);
    expect(flare.flags.noValsalva).toBe(true);
    expect(flare.flags.noStraining).toBe(true);
    expect(flare.flags.noAxialLoad).toBe(true);
    expect(flare.flags.noDeepSquatDeadlift).toBe(true);
    expect(flare.flags.noSaddle).toBe(true);
    expect(formatMedicalGuidanceForPrompt(flare, "workout")).toMatch(/обострения|Вальсальвы/i);

    const bleedingFlare = analyzeMedicalProfile("геморрой 3 стадии, выпадение узлов, сейчас кровит", "", "", "calm");
    expect(bleedingFlare.flags.flareMode).toBe(true);
    expect(bleedingFlare.flags.noValsalva).toBe(true);
    expect(bleedingFlare.flags.noStraining).toBe(true);
  });

  it("marks MS flare mode when active MRI lesion or rituximab/heat intolerance is mentioned", () => {
    const guidance = analyzeMedicalProfile("рассеянный склероз, активный очаг на мрт, непереносимость жары", "", "", "calm");
    const msRule = guidance.profiles.find((p) => p.id === "ms_neuro");
    expect(msRule?.flare).toBe(true);
    expect(guidance.flags.heatSensitive).toBe(true);
    expect(guidance.flags.noOverheating).toBe(true);
    expect(guidance.flags.flareMode).toBe(true);
    expect(formatMedicalGuidanceForPrompt(guidance, "workout")).toMatch(/перегрузок|до отказа/i);
  });

  it("handles GI profile with frequent vomiting, DGR, DSO, biliary sludge, dyspepsia, SIBO, CTD", () => {
    const sample =
      "частая рвота; хронический гастродуоденит на фоне дгр, обострение; джвп, дсо, биллиардный сладж, холецистит вне обострения; сибр; диспенсия, спазм сфинктера одди; синдром дисплазии соединительных тканей, артрит ремиссия";
    const guidance = analyzeMedicalProfile(sample, "", "", "calm");
    const ids = guidance.profiles.map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining(["upper_gi", "biliary", "sibo_ibs", "ctd_joints"]));
    expect(guidance.flags.gentleGi).toBe(true);
    expect(guidance.flags.flareMode).toBe(true);
    const advicePrompt = formatMedicalGuidanceForPrompt(guidance, "advice");
    expect(advicePrompt).toMatch(/микропорции/i);
    expect(advicePrompt).toMatch(/регидратац/i);
    expect(advicePrompt).toMatch(/нет давления по дефициту/i);
    expect(advicePrompt).toMatch(/гастроэнтеролог/i);
  });
});
