import { describe, expect, it } from 'vitest';
import { fetchWeather, forecastUrl, HOURS_AHEAD, parseOpenMeteo } from '../server/src/weather.js';

function sampleResponse() {
  const hours = Array.from({ length: 48 }, (_, i) => {
    const d = Math.floor(i / 24);
    return `2026-11-${24 + d}T${String(i % 24).padStart(2, '0')}:00`;
  });
  return {
    current: { time: '2026-11-24T09:15', temperature_2m: 47.6, weather_code: 2, is_day: 1 },
    hourly: {
      time: hours,
      temperature_2m: hours.map((_, i) => 40 + (i % 24) / 2),
      weather_code: hours.map(() => 3),
      precipitation_probability: hours.map((_, i) => (i === 10 ? null : 20)),
    },
    daily: {
      time: ['2026-11-24', '2026-11-25'],
      weather_code: [2, 61],
      temperature_2m_max: [56.2, 50],
      temperature_2m_min: [41.1, null],
      precipitation_probability_max: [10, 80],
      sunrise: ['2026-11-24T06:58', '2026-11-25T06:59'],
      sunset: ['2026-11-24T16:51', '2026-11-25T16:51'],
    },
  };
}

describe('forecastUrl', () => {
  it('asks for Fahrenheit in the household zone by default', () => {
    const url = new URL(forecastUrl({ latitude: 40.71, longitude: -74.01, timezone: 'America/New_York' }));
    expect(url.hostname).toBe('api.open-meteo.com');
    expect(url.searchParams.get('temperature_unit')).toBe('fahrenheit');
    expect(url.searchParams.get('timezone')).toBe('America/New_York');
  });

  it('asks for Celsius when configured', () => {
    const url = new URL(forecastUrl({ latitude: 52.52, longitude: 13.41, timezone: 'Europe/Berlin', temperatureUnit: 'C' }));
    expect(url.searchParams.get('temperature_unit')).toBe('celsius');
  });
});

describe('parseOpenMeteo', () => {
  it('normalises current conditions and daily data', () => {
    const w = parseOpenMeteo(sampleResponse());
    expect(w.unit).toBe('F');
    expect(w.current).toEqual({ temp: 47.6, code: 2, isDay: true });
    expect(w.daily[0]).toEqual({
      date: '2026-11-24',
      code: 2,
      high: 56.2,
      low: 41.1,
      precipChance: 10,
      sunrise: '2026-11-24T06:58',
      sunset: '2026-11-24T16:51',
    });
  });

  it('drops days with missing model values rather than showing nonsense', () => {
    expect(parseOpenMeteo(sampleResponse()).daily).toHaveLength(1);
  });

  it('starts the hourly list at the current hour', () => {
    const w = parseOpenMeteo(sampleResponse());
    expect(w.hourly).toHaveLength(HOURS_AHEAD);
    expect(w.hourly[0]?.time).toBe('2026-11-24T09:00');
    expect(w.hourly[1]?.precipChance).toBeNull();
  });

  it('rejects an unexpected shape', () => {
    expect(() => parseOpenMeteo({ error: true, reason: 'bad request' })).toThrow();
  });

  it('rejects a response with no usable days', () => {
    const r = sampleResponse();
    r.daily.temperature_2m_max = [null as unknown as number, null as unknown as number];
    expect(() => parseOpenMeteo(r)).toThrow(/no daily forecast/);
  });
});

describe('fetchWeather', () => {
  const loc = { latitude: 1, longitude: 2, timezone: 'UTC' };

  it('fails on a non-OK response', async () => {
    const fake = (async () => new Response('busy', { status: 503 })) as typeof fetch;
    await expect(fetchWeather(loc, fake)).rejects.toThrow('503');
  });

  it('parses a successful response', async () => {
    const fake = (async () => Response.json(sampleResponse())) as typeof fetch;
    expect((await fetchWeather(loc, fake)).current.temp).toBe(47.6);
  });

  it('labels the result with the unit it asked for', async () => {
    const fake = (async () => Response.json(sampleResponse())) as typeof fetch;
    expect((await fetchWeather({ ...loc, temperatureUnit: 'C' }, fake)).unit).toBe('C');
  });
});
