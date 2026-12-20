/**
 * Pure Open-Meteo weather helpers (no network calls, easy to unit test).
 * Heat warnings trigger ONLY at >= 22 °C.
 */

export interface WeatherSnapshot {
  temp_c: number;
  feels_like_c: number;
  humidity_pct: number;
  weather_code: number;
  wind_kmh: number;
  city?: string | null;
  fetched_at: string;
}

export interface WeatherSummary {
  label: string;
  heatWarning: boolean;
  coldOrIcy: boolean;
  tip: string;
}

const ICY_OR_SNOW_CODES = new Set([56, 57, 66, 67, 71, 73, 75, 77, 85, 86]);

export function weatherCacheKey(lat: number, lon: number): string {
  return `${(Math.round(lat * 10) / 10).toFixed(1)},${(Math.round(lon * 10) / 10).toFixed(1)}`;
}

export function isHeatWarningTemp(tempC: number, feelsLikeC?: number | null): boolean {
  return tempC >= 22 || (feelsLikeC != null && feelsLikeC >= 22);
}

export function isColdOrIcy(weatherCode: number, tempC: number): boolean {
  return tempC <= 2 || ICY_OR_SNOW_CODES.has(weatherCode);
}

export function weatherCodeRu(code: number): string {
  if (code === 0) return "ясно";
  if (code >= 1 && code <= 3) return "переменная облачность";
  if (code === 45 || code === 48) return "туман";
  if (code >= 51 && code <= 55) return "морось";
  if (code === 56 || code === 57 || code === 66 || code === 67) return "ледяной дождь / гололёд";
  if ((code >= 61 && code <= 65) || (code >= 80 && code <= 82)) return "дождь";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "снег";
  if (code >= 95) return "гроза";
  return "погода";
}

export function summarizeWeather(w: WeatherSnapshot, heatSensitive = false): WeatherSummary {
  const heat = isHeatWarningTemp(w.temp_c, w.feels_like_c);
  const icy = isColdOrIcy(w.weather_code, w.temp_c);
  const desc = weatherCodeRu(w.weather_code);
  const label = `${Math.round(w.temp_c)} °C, ${desc}`;

  if (heat) {
    return {
      label,
      heatWarning: true,
      coldOrIcy: false,
      tip: heatSensitive
        ? "Тёплая погода (от +22 °C): при чувствительности к перегреву выбери прохладный час, воду и короткие паузы."
        : "Тёплая погода (от +22 °C): возьми воду и держи тень в прогулке.",
    };
  }
  if (icy) {
    return {
      label,
      heatWarning: false,
      coldOrIcy: true,
      tip: "Холодно или возможен гололёд: если скользко, переключи день на домашний блок в 1 тап.",
    };
  }
  return {
    label,
    heatWarning: false,
    coldOrIcy: false,
    tip: "Хорошая погода для спокойной прогулки.",
  };
}
