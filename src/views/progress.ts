import { renderChart } from "../charts";
import { n0, n1 } from "../format";
import { ru } from "../i18n/ru";
import { rollingAvg7 } from "../../shared/nutrition";
import { getUiVisual } from "../../shared/visuals";

export function progressView(state: { history: any; historyDays: 7 | 30; me: any; uiVisualSeed?: number }) {
  const days = state.history?.days || [];
  const profileWeight = state.history?.profile_weight_kg ?? state.me?.user?.weight_kg ?? null;
  const latestWeight = [...days].reverse().find((d: any) => d.weight_kg != null)?.weight_kg ?? profileWeight;
  const s = state.me?.settings || {};
  const loggedDays = days.filter((d: any) => d.has_meals);
  const avgKcal7 = rollingAvg7(loggedDays.map((d: any) => d.kcal));
  const avgProtein7 = rollingAvg7(loggedDays.map((d: any) => d.protein_g));

  return `
    <div class="bento anim-in">
      <section class="card span-12">
        <div class="spread wrap-gap">
          <div>
            <h2>${ru.progress}</h2>
            <p class="muted">Средние считаются только по заполненным дням. Текущий день помечен пунктиром.</p>
            ${
              avgKcal7 != null || avgProtein7 != null
                ? `<p class="tiny tnum"><strong>${ru.avg7Label}:</strong> ${avgKcal7 != null ? `${n0(avgKcal7)} ккал` : "-"}${avgProtein7 != null ? ` · ${n1(avgProtein7)} г белка` : ""}</p>`
                : ""
            }
            ${
              s.target_weight_kg != null && latestWeight != null
                ? `<p class="tiny tnum"><strong>Ориентир веса:</strong> ${n1(latestWeight)} → ${n1(s.target_weight_kg)} кг (осталось ${n1(Math.abs(latestWeight - s.target_weight_kg))} кг${s.target_months ? ` · план ${s.target_months} мес.` : ""})</p>`
                : ""
            }
          </div>
          <div class="segmented">
            <button type="button" class="${state.historyDays === 7 ? "on" : ""}" data-days="7">${ru.days7}</button>
            <button type="button" class="${state.historyDays === 30 ? "on" : ""}" data-days="30">${ru.days30}</button>
          </div>
        </div>
      </section>

      ${
        loggedDays.length === 0
          ? `<section class="card span-12 stack empty-card">
               <img src="${getUiVisual("empty-progress", state.me?.user?.sex, state.uiVisualSeed)}" alt="" width="768" height="576" loading="lazy" class="empty-visual" />
               <p class="muted">Добавь первые записи питания, чтобы увидеть тренды и 7-дневное среднее.</p>
             </section>`
          : ""
      }

      <section class="card span-6">
        <h3>Калории</h3>
        ${renderChart({ days, key: "kcal", targetKey: "kcal_target", color: "#2563EB", unit: "ккал", title: "График калорий", decimals: 0 })}
      </section>
      <section class="card span-6">
        <h3>Белки</h3>
        ${renderChart({ days, key: "protein_g", targetKey: "protein_target", color: "#0D9488", unit: "г", title: "График белка", decimals: 1 })}
      </section>
      <section class="card span-6">
        <h3>Жиры</h3>
        ${renderChart({ days, key: "fat_g", targetKey: "fat_target", color: "#D97706", unit: "г", title: "График жиров", decimals: 1 })}
      </section>
      <section class="card span-6">
        <h3>Углеводы</h3>
        ${renderChart({ days, key: "carbs_g", targetKey: "carbs_target", color: "#4F46E5", unit: "г", title: "График углеводов", decimals: 1 })}
      </section>
      <section class="card span-6">
        <h3>Вес</h3>
        ${renderChart({ days, key: "weight_kg", color: "#0284C7", unit: "кг", title: "График веса", fallbackValue: profileWeight, decimals: 1 })}
      </section>
      <section class="card span-6">
        <h3>Шаги</h3>
        ${renderChart({ days, key: "steps", targetKey: "steps_goal_min", color: "#1E40AF", unit: "шагов", title: "График шагов", decimals: 0 })}
      </section>
      ${
        s.module_water !== false
          ? `<section class="card span-6">
               <h3>Вода</h3>
               ${renderChart({ days, key: "water_ml", targetKey: "water_goal_ml", color: "#0EA5E9", unit: "мл", title: "График воды", decimals: 0 })}
             </section>`
          : ""
      }
      <section class="card span-6">
        <h3>Сон</h3>
        ${renderChart({ days, key: "sleep_hours", color: "#6366F1", unit: "ч", title: "График сна", decimals: 1 })}
      </section>
      <section class="card span-6">
        <h3>Энергия</h3>
        ${renderChart({ days, key: "energy", color: "#0F766E", unit: "из 5", title: "График энергии", decimals: 0 })}
      </section>
    </div>
  `;
}
