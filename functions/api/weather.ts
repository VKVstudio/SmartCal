import { summarizeWeather, weatherCacheKey, type WeatherSnapshot } from "../../shared/weather";
import { analyzeMedicalProfile } from "../../shared/medical-rules";
import { json, withUser } from "../lib/handler";
import { getHealthProfile, getSettings } from "../lib/store";

const CACHE_TTL_MS = 4 * 60 * 60 * 1000;

export const onRequestGet = withUser(async ({ request, env, user }) => {
  const url = new URL(request.url);
  const cityQuery = url.searchParams.get("city")?.trim();
  const settings = await getSettings(env.DB, user.id);

  // City geocoding helper (manual city lookup)
  if (cityQuery) {
    try {
      const geoRes = await fetch(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cityQuery)}&count=1&language=ru&format=json`,
      );
      if (!geoRes.ok) return json({ ok: false, error: "Не удалось найти город" }, 502);
      const data = (await geoRes.json()) as { results?: Array<{ name: string; latitude: number; longitude: number; country?: string }> };
      const first = data.results?.[0];
      if (!first) return json({ ok: false, error: "Город не найден" }, 404);
      await env.DB.prepare("UPDATE settings SET weather_lat = ?, weather_lon = ?, weather_city = ? WHERE user_id = ?")
        .bind(first.latitude, first.longitude, first.name, user.id)
        .run();
      return json({
        ok: true,
        city: first.name,
        lat: first.latitude,
        lon: first.longitude,
      });
    } catch {
      return json({ ok: false, error: "Погода временно недоступна" }, 502);
    }
  }

  const latParam = url.searchParams.get("lat");
  const lonParam = url.searchParams.get("lon");
  const savedRow = await env.DB.prepare("SELECT weather_lat, weather_lon, weather_city FROM settings WHERE user_id = ?")
    .bind(user.id)
    .first<{ weather_lat: number | null; weather_lon: number | null; weather_city: string | null }>()
    .catch(() => null);

  const lat = latParam != null ? Number(latParam) : savedRow?.weather_lat ?? null;
  const lon = lonParam != null ? Number(lonParam) : savedRow?.weather_lon ?? null;

  if (lat == null || lon == null || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    return json({ available: false, city: savedRow?.weather_city ?? null });
  }

  if (latParam != null && lonParam != null) {
    await env.DB.prepare("UPDATE settings SET weather_lat = ?, weather_lon = ? WHERE user_id = ?")
      .bind(lat, lon, user.id)
      .run()
      .catch(() => {});
  }

  const key = weatherCacheKey(lat, lon);
  const cached = await env.DB.prepare("SELECT json, fetched_at FROM weather_cache WHERE cache_key = ?")
    .bind(key)
    .first<{ json: string; fetched_at: string }>()
    .catch(() => null);

  let snapshot: WeatherSnapshot | null = null;
  if (cached && Date.now() - Date.parse(cached.fetched_at) < CACHE_TTL_MS) {
    try {
      snapshot = JSON.parse(cached.json) as WeatherSnapshot;
    } catch {
      snapshot = null;
    }
  }

  if (!snapshot) {
    try {
      const apiUrl = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(String(lat))}&longitude=${encodeURIComponent(String(lon))}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&timezone=auto`;
      const res = await fetch(apiUrl);
      if (!res.ok) throw new Error("weather_upstream");
      const data = (await res.json()) as {
        current?: {
          temperature_2m?: number;
          relative_humidity_2m?: number;
          apparent_temperature?: number;
          weather_code?: number;
          wind_speed_10m?: number;
        };
      };
      const cur = data.current;
      if (!cur || typeof cur.temperature_2m !== "number") throw new Error("weather_shape");
      snapshot = {
        temp_c: cur.temperature_2m,
        feels_like_c: typeof cur.apparent_temperature === "number" ? cur.apparent_temperature : cur.temperature_2m,
        humidity_pct: typeof cur.relative_humidity_2m === "number" ? cur.relative_humidity_2m : 50,
        weather_code: typeof cur.weather_code === "number" ? cur.weather_code : 0,
        wind_kmh: typeof cur.wind_speed_10m === "number" ? cur.wind_speed_10m : 0,
        city: savedRow?.weather_city ?? null,
        fetched_at: new Date().toISOString(),
      };
      await env.DB.prepare(
        `INSERT INTO weather_cache (cache_key, json, fetched_at)
         VALUES (?, ?, ?)
         ON CONFLICT(cache_key) DO UPDATE SET json = excluded.json, fetched_at = excluded.fetched_at`,
      )
        .bind(key, JSON.stringify(snapshot), snapshot.fetched_at)
        .run()
        .catch(() => {});
    } catch {
      if (cached) {
        try {
          snapshot = JSON.parse(cached.json) as WeatherSnapshot;
        } catch {
          return json({ available: false, error: "Погода временно недоступна" });
        }
      } else {
        return json({ available: false, error: "Погода временно недоступна" });
      }
    }
  }

  const profile = await getHealthProfile(env.DB, user.id);
  const med = settings.module_medical
    ? analyzeMedicalProfile(profile.medical_conditions, profile.medical_notes, "", settings.health_state)
    : null;
  const summary = summarizeWeather(snapshot, Boolean(med?.flags.heatSensitive || med?.flags.noOverheating));

  return json({
    available: true,
    weather: { ...snapshot, city: savedRow?.weather_city ?? snapshot.city ?? null },
    summary,
    cached: Boolean(cached && cached.fetched_at === snapshot.fetched_at),
  });
});
