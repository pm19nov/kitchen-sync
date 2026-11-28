/** Open-Meteo forecast client (free, no API key). */
import { z } from 'zod';
import type { TemperatureUnit, Weather, WeatherDay, WeatherHour } from '../../shared/types.js';

const num = z.number().nullable();

/** The subset of Open-Meteo's response we use. Values can be null for missing model data. */
const openMeteoSchema = z.object({
  current: z.object({
    time: z.string(),
    temperature_2m: z.number(),
    weather_code: z.number(),
    is_day: z.number(),
  }),
  hourly: z.object({
    time: z.array(z.string()),
    temperature_2m: z.array(num),
    weather_code: z.array(num),
    precipitation_probability: z.array(num),
  }),
  daily: z.object({
    time: z.array(z.string()),
    weather_code: z.array(num),
    temperature_2m_max: z.array(num),
    temperature_2m_min: z.array(num),
    precipitation_probability_max: z.array(num),
    sunrise: z.array(z.string()),
    sunset: z.array(z.string()),
  }),
});

/** Schema for our own normalised shape, used to validate the disk cache. */
export const weatherSchema: z.ZodType<Weather> = z.object({
  unit: z.enum(['F', 'C']),
  current: z.object({ temp: z.number(), code: z.number(), isDay: z.boolean() }),
  daily: z.array(
    z.object({
      date: z.string(),
      code: z.number(),
      high: z.number(),
      low: z.number(),
      precipChance: num,
      sunrise: z.string(),
      sunset: z.string(),
    }),
  ),
  hourly: z.array(z.object({ time: z.string(), temp: z.number(), code: z.number(), precipChance: num })),
});

export interface Location {
  latitude: number;
  longitude: number;
  timezone: string;
  /** Defaults to Fahrenheit. */
  temperatureUnit?: TemperatureUnit;
}

export function forecastUrl({ latitude, longitude, timezone, temperatureUnit = 'F' }: Location): string {
  const params = new URLSearchParams({
    latitude: latitude.toFixed(4),
    longitude: longitude.toFixed(4),
    timezone,
    temperature_unit: temperatureUnit === 'C' ? 'celsius' : 'fahrenheit',
    forecast_days: '7',
    current: 'temperature_2m,weather_code,is_day',
    hourly: 'temperature_2m,weather_code,precipitation_probability',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset',
  });
  return `https://api.open-meteo.com/v1/forecast?${params}`;
}

export const HOURS_AHEAD = 12;

const USER_AGENT = 'kitchen-sync (open-source wall display)';

/** Validates and normalises an Open-Meteo response. Throws on an unexpected shape. */
export function parseOpenMeteo(raw: unknown, unit: TemperatureUnit = 'F'): Weather {
  const r = openMeteoSchema.parse(raw);

  const daily: WeatherDay[] = [];
  r.daily.time.forEach((date, i) => {
    const code = r.daily.weather_code[i];
    const high = r.daily.temperature_2m_max[i];
    const low = r.daily.temperature_2m_min[i];
    const sunrise = r.daily.sunrise[i];
    const sunset = r.daily.sunset[i];
    if (code == null || high == null || low == null || sunrise == null || sunset == null) return;
    daily.push({ date, code, high, low, precipChance: r.daily.precipitation_probability_max[i] ?? null, sunrise, sunset });
  });

  // Open-Meteo times are local wall times ("2026-11-24T09:15"), so comparing the hour prefix is safe.
  const currentHour = r.current.time.slice(0, 13);
  const hourly: WeatherHour[] = [];
  r.hourly.time.forEach((time, i) => {
    if (hourly.length >= HOURS_AHEAD || time.slice(0, 13) < currentHour) return;
    const temp = r.hourly.temperature_2m[i];
    const code = r.hourly.weather_code[i];
    if (temp == null || code == null) return;
    hourly.push({ time, temp, code, precipChance: r.hourly.precipitation_probability[i] ?? null });
  });

  if (daily.length === 0) throw new Error('Open-Meteo returned no daily forecast');

  return {
    unit,
    current: { temp: r.current.temperature_2m, code: r.current.weather_code, isDay: r.current.is_day === 1 },
    daily,
    hourly,
  };
}

export async function fetchWeather(location: Location, fetchImpl: typeof fetch = fetch): Promise<Weather> {
  const res = await fetchImpl(forecastUrl(location), {
    signal: AbortSignal.timeout(10_000),
    headers: { 'user-agent': USER_AGENT },
  });
  if (!res.ok) throw new Error(`Open-Meteo responded ${res.status}`);
  return parseOpenMeteo(await res.json(), location.temperatureUnit ?? 'F');
}
