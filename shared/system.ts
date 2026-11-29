/**
 * When a system reading deserves attention. Raspberry Pi 4/400: the firmware starts soft-throttling at 80 °C
 * and hard-throttles at 85 °C; under-voltage means the power supply is too weak (crashes, SD-card damage).
 */
import type { SystemStats } from './types.js';

export type Level = 'ok' | 'warn' | 'alert';

export const THRESHOLDS = {
  cpu: { warn: 85, alert: 97 },
  memory: { warn: 85, alert: 94 },
  temperatureC: { warn: 70, alert: 80 },
} as const;

const level = (value: number | null, t: { warn: number; alert: number }): Level =>
  value === null ? 'ok' : value >= t.alert ? 'alert' : value >= t.warn ? 'warn' : 'ok';

export interface SystemLevels {
  cpu: Level;
  memory: Level;
  temperature: Level;
  /** Under-voltage right now, or the firmware is throttling. */
  power: Level;
  /** The worst of the above. */
  overall: Level;
}

export function systemLevels(s: SystemStats): SystemLevels {
  const cpu = level(s.cpuPercent, THRESHOLDS.cpu);
  const memory = level(s.memoryPercent, THRESHOLDS.memory);
  const temperature = level(s.temperatureC, THRESHOLDS.temperatureC);
  const power: Level = s.power?.underVoltage ? 'alert' : s.power?.throttled ? 'warn' : 'ok';
  const rank = { ok: 0, warn: 1, alert: 2 } as const;
  const overall = [cpu, memory, temperature, power].reduce<Level>((a, b) => (rank[b] > rank[a] ? b : a), 'ok');
  return { cpu, memory, temperature, power, overall };
}

/** "52°C": the chip's temperature is always shown in °C, as chip temperatures are quoted (in °F a healthy 55 °C reads as
 * an alarming-looking 131 °F, and it is easily mistaken for the room). */
export function formatDeviceTemp(celsius: number): string {
  return `${Math.round(celsius)}°C`;
}
