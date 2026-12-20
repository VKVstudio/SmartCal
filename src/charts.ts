import { escapeHtml, n0, n1, ruDate } from "./format";

export interface ChartOptions {
  days: any[];
  key: string;
  targetKey?: string | null;
  color: string;
  unit: string;
  title: string;
  fallbackValue?: number | null;
  decimals?: 0 | 1;
}

/**
 * Interactive SVG line chart built for SmartCal Progress:
 * - Gaps on empty days (never plots missing days as 0)
 * - Dashed segment + marker for unfinished today ("день идёт")
 * - Y-axis ticks & labeled dashed target line
 * - Averages calculated strictly over non-empty days
 * - Tap/click tooltip via native data-tip elements wired by main.ts
 */
export function renderChart(opts: ChartOptions): string {
  const { days, key, targetKey = null, color, unit, title, fallbackValue = null, decimals = 0 } = opts;
  const fmt = decimals === 1 ? n1 : n0;
  if (!days.length) return `<p class="muted">Пока нет данных.</p>`;

  const pointsRaw = days.map((d, i) => {
    const raw = d[key];
    const missing = raw == null || raw === "" || (key === "weight_kg" && Number(raw) <= 0);
    return {
      i,
      date: String(d.date),
      isToday: Boolean(d.is_today),
      value: missing ? null : Number(raw),
    };
  });

  const known = pointsRaw.filter((p) => p.value != null) as Array<{ i: number; date: string; isToday: boolean; value: number }>;

  if (!known.length) {
    if (fallbackValue != null && fallbackValue > 0) {
      return `
        <div class="chart-meta">
          <span>Стартовое значение из профиля</span>
          <strong>${fmt(fallbackValue)} ${unit}</strong>
        </div>
        <div class="chart-single-pill">
          <span>Запиши новый замер во вкладке «Сегодня» — здесь появится динамика.</span>
        </div>`;
    }
    return `<p class="muted chart-empty">Нет записей за этот период. Пустые дни не считаются за ноль.</p>`;
  }

  // Average strictly over filled days (excluding unfinished today for nutrition if other days exist)
  const completedKnown = known.filter((p) => !p.isToday);
  const avgPool = completedKnown.length > 0 && (key === "kcal" || key === "protein_g" || key === "fat_g" || key === "carbs_g")
    ? completedKnown
    : known;
  const avg = avgPool.reduce((s, p) => s + p.value, 0) / avgPool.length;
  const target = targetKey ? Number(days[days.length - 1]?.[targetKey] || 0) : 0;

  if (known.length === 1) {
    const only = known[0];
    return `
      <div class="chart-meta">
        <span>${ruDate(only.date)}${only.isToday ? " · день идёт" : ""}</span>
        <strong>${fmt(only.value)} ${unit}</strong>
      </div>
      ${target > 0 ? `<div class="muted chart-sub">Цель: ${fmt(target)} ${unit}</div>` : ""}
      <div class="chart-single-pill">Пока одна точка. Добавь ещё один день — появится линия.</div>`;
  }

  let maxVal = Math.max(...known.map((p) => p.value), target, 1);
  let minVal = 0;
  if (unit === "кг") {
    minVal = Math.max(0, Math.min(...known.map((p) => p.value)) - 1.5);
    maxVal = Math.max(...known.map((p) => p.value), target) + 1.5;
  } else {
    maxVal = Math.ceil(maxVal * 1.12);
  }
  const span = Math.max(maxVal - minVal, 1);

  const w = 360;
  const h = 188;
  const padL = 44;
  const padR = 16;
  const padT = 16;
  const padB = 30;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;
  const xAt = (i: number) => padL + (days.length === 1 ? innerW / 2 : (i / (days.length - 1)) * innerW);
  const yAt = (v: number) => padT + innerH - ((v - minVal) / span) * innerH;

  // Build segments so missing days create real gaps (no false drop to 0)
  const solidSegments: string[] = [];
  const dashedSegments: string[] = [];
  let prev: { i: number; value: number; isToday: boolean } | null = null;
  for (const p of pointsRaw) {
    if (p.value == null) {
      prev = null;
      continue;
    }
    if (prev) {
      const seg = `M ${xAt(prev.i).toFixed(1)} ${yAt(prev.value).toFixed(1)} L ${xAt(p.i).toFixed(1)} ${yAt(p.value).toFixed(1)}`;
      if (p.isToday) dashedSegments.push(seg);
      else solidSegments.push(seg);
    }
    prev = { i: p.i, value: p.value, isToday: p.isToday };
  }

  // Y-axis ticks (3 horizontal guide lines)
  const tickValues = [minVal, minVal + span / 2, maxVal];
  const gridLines = tickValues
    .map((tv) => {
      const y = yAt(tv);
      return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${w - padR}" y2="${y.toFixed(1)}" stroke="var(--chart-grid)" stroke-width="1" />
        <text x="${padL - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--muted)">${fmt(tv)}</text>`;
    })
    .join("");

  const targetY = target > 0 ? yAt(target) : null;
  const targetLine =
    targetY != null
      ? `<line x1="${padL}" y1="${targetY.toFixed(1)}" x2="${w - padR}" y2="${targetY.toFixed(1)}" stroke="${color}" stroke-opacity="0.5" stroke-dasharray="4 4" stroke-width="1.5" />
         <rect x="${w - padR - 74}" y="${Math.max(padT - 8, targetY - 16).toFixed(1)}" width="74" height="15" rx="6" fill="var(--card)" fill-opacity="0.92" />
         <text x="${w - padR - 4}" y="${Math.max(padT + 3, targetY - 5).toFixed(1)}" text-anchor="end" font-size="9.5" font-weight="600" fill="${color}">Цель ${fmt(target)}</text>`
      : "";

  const dots = known
    .map((p) => {
      const cx = xAt(p.i).toFixed(1);
      const cy = yAt(p.value).toFixed(1);
      const tipText = `${ruDate(p.date)}: ${fmt(p.value)} ${unit}${p.isToday ? " (день идёт)" : ""}`;
      return `<g class="chart-pt" tabindex="0" role="button" aria-label="${escapeHtml(tipText)}" data-chart-tip="${escapeHtml(tipText)}">
        <circle cx="${cx}" cy="${cy}" r="12" fill="transparent" />
        <circle cx="${cx}" cy="${cy}" r="${p.isToday ? 4.5 : 3.5}" fill="${p.isToday ? "var(--card)" : color}" stroke="${color}" stroke-width="${p.isToday ? 2.5 : 1.5}" />
      </g>`;
    })
    .join("");

  // X-axis labels (max 3 so never cramped at 360px)
  const indices = [...new Set([0, Math.floor((days.length - 1) / 2), days.length - 1])];
  const xLabels = indices
    .map((idx, pos) => {
      const anchor = pos === 0 ? "start" : pos === indices.length - 1 ? "end" : "middle";
      const d = days[idx];
      return `<text x="${xAt(idx).toFixed(1)}" y="${h - 8}" text-anchor="${anchor}" font-size="10" fill="var(--muted)">${d.is_today ? "Сегодня" : ruDate(d.date)}</text>`;
    })
    .join("");

  const hasToday = known.some((p) => p.isToday);
  const hasGaps = pointsRaw.some((p) => p.value == null);

  return `
    <div class="chart-meta">
      <span>Среднее (за ${avgPool.length} дн.): <strong>${fmt(avg)} ${unit}</strong></span>
      <span class="chart-tip-readout muted" data-tip-box>${hasToday ? "пунктир — день идёт" : hasGaps ? "пропуски = нет записей" : ""}</span>
    </div>
    <svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="${escapeHtml(title)}">
      ${gridLines}
      ${targetLine}
      ${solidSegments.map((d) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />`).join("")}
      ${dashedSegments.map((d) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="2.2" stroke-dasharray="5 5" stroke-linecap="round" />`).join("")}
      ${dots}
      ${xLabels}
    </svg>`;
}
