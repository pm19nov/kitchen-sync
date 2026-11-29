import type os from 'node:os';
import { describe, expect, it } from 'vitest';
import { formatDeviceTemp, systemLevels } from '../shared/system.js';
import type { SystemStats } from '../shared/types.js';
import { cpuPercent, cpuTimes, parseMeminfo, parseThermal, parseThrottled, SystemMonitor, type SystemProbe } from '../server/src/system.js';

const MEMINFO = `MemTotal:        3884096 kB
MemFree:          212340 kB
MemAvailable:    2516480 kB
Buffers:           51200 kB
`;

const core = (user: number, idle: number): os.CpuInfo => ({ model: 'x', speed: 1500, times: { user, nice: 0, sys: 0, idle, irq: 0 } });

describe('parsers', () => {
  it('reads MemTotal and MemAvailable (not MemFree)', () => {
    expect(parseMeminfo(MEMINFO)).toEqual({ totalMb: 3793, availableMb: 2458 });
    expect(parseMeminfo('garbage')).toBeNull();
  });

  it('reads the thermal zone in millidegrees and drops nonsense', () => {
    expect(parseThermal('47236\n')).toBe(47.2);
    expect(parseThermal('-273000')).toBeNull();
    expect(parseThermal('n/a')).toBeNull();
  });

  it('decodes the Pi firmware flags', () => {
    expect(parseThrottled('throttled=0x0')).toEqual({ underVoltage: false, throttled: false, everUnderVoltage: false });
    expect(parseThrottled('0x50005')).toEqual({ underVoltage: true, throttled: true, everUnderVoltage: true });
    expect(parseThrottled('0x50000')).toEqual({ underVoltage: false, throttled: false, everUnderVoltage: true });
    expect(parseThrottled('')).toBeNull();
  });

  it('computes CPU use between two samples across all cores', () => {
    const a = cpuTimes([core(100, 900), core(100, 900)]);
    const b = cpuTimes([core(150, 950), core(200, 900)]); // core 1: 50 busy / 100; core 2: 100 busy / 100
    expect(cpuPercent(a, b)).toBe(75);
    expect(cpuPercent(b, b)).toBeNull();
  });
});

function probe(
  files: Record<string, string>,
  cpus: () => os.CpuInfo[],
  extra: { dirs?: Record<string, string[]>; vcgencmd?: string | null } = {},
): SystemProbe & { reads: string[]; runs: number } {
  const reads: string[] = [];
  const p = {
    reads,
    runs: 0,
    list: async (dir: string) => {
      const d = extra.dirs?.[dir];
      if (!d) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
      return d;
    },
    run: async () => {
      p.runs++;
      if (extra.vcgencmd == null) throw Object.assign(new Error('not found'), { code: 'ENOENT' });
      return extra.vcgencmd;
    },
    read: async (f: string) => {
      reads.push(f);
      if (f in files) return files[f]!;
      throw Object.assign(new Error('missing'), { code: 'ENOENT' });
    },
    cpus,
    totalmem: () => 8 * 1024 ** 3,
    freemem: () => 2 * 1024 ** 3,
    loadavg: () => [0.42, 0, 0],
    uptime: () => 1234.4,
    now: () => Date.parse('2026-11-28T10:00:00Z'),
  };
  return p;
}

describe('SystemMonitor', () => {
  it('reports a Raspberry Pi: memory, temperature, power, then CPU from the second sample', async () => {
    let busy = 100;
    const p = probe(
      {
        '/proc/meminfo': MEMINFO,
        '/sys/class/thermal/thermal_zone0/temp': '52100',
        '/sys/devices/platform/soc/soc:firmware/get_throttled': '0x0',
      },
      () => [core((busy += 50), 1000)],
    );
    const m = new SystemMonitor(p);
    const first = await m.sample();
    expect(first).toMatchObject({
      cpuPercent: null,
      memoryPercent: 35,
      memoryTotalMb: 3793,
      temperatureC: 52.1,
      load1: 0.42,
      uptimeSeconds: 1234,
    });
    expect(first.power).toEqual({ underVoltage: false, throttled: false, everUnderVoltage: false });
    // Idle didn't move, busy did: 100% busy.
    expect((await m.sample()).cpuPercent).toBe(100);
  });

  it('reads power from vcgencmd (once a minute) and the rpi_volt alarm on Raspberry Pi OS Trixie', async () => {
    const p = probe(
      {
        '/sys/class/hwmon/hwmon1/name': 'rpi_volt\n',
        '/sys/class/hwmon/hwmon1/in0_lcrit_alarm': '0\n',
        '/sys/class/hwmon/hwmon0/name': 'cpu_thermal\n',
      },
      () => [core(1, 1)],
      { dirs: { '/sys/class/hwmon': ['hwmon0', 'hwmon1'] }, vcgencmd: 'throttled=0x0\n' },
    );
    const m = new SystemMonitor(p);
    expect((await m.sample()).power).toEqual({ underVoltage: false, throttled: false, everUnderVoltage: false });
    await m.sample();
    expect(p.runs).toBe(1); // cached for a minute
  });

  it('raises under-voltage from the live kernel alarm', async () => {
    const p = probe({ '/sys/class/hwmon/hwmon1/name': 'rpi_volt', '/sys/class/hwmon/hwmon1/in0_lcrit_alarm': '1' }, () => [core(1, 1)], {
      dirs: { '/sys/class/hwmon': ['hwmon1'] },
      vcgencmd: null,
    });
    expect((await new SystemMonitor(p).sample()).power).toEqual({ underVoltage: true, throttled: false, everUnderVoltage: true });
  });

  it('falls back to os memory and leaves Pi-only readings null elsewhere (a Mac), reading missing files once', async () => {
    const p = probe({}, () => [core(1, 1)]);
    const m = new SystemMonitor(p);
    await m.sample();
    const s = await m.sample();
    expect(s).toMatchObject({ memoryPercent: 75, memoryTotalMb: 8192, temperatureC: null, power: null });
    expect(p.reads).toHaveLength(3);
    expect(p.runs).toBe(1); // vcgencmd isn't there: never asked again
  });
});

const stats = (over: Partial<SystemStats>): SystemStats => ({
  cpuPercent: 10,
  memoryPercent: 40,
  memoryUsedMb: 1500,
  memoryTotalMb: 3800,
  temperatureC: 50,
  power: { underVoltage: false, throttled: false, everUnderVoltage: false },
  load1: 0.3,
  uptimeSeconds: 100,
  sampledAt: '2026-11-28T10:00:00.000Z',
  ...over,
});

describe('systemLevels', () => {
  it('is calm on a healthy Pi', () => {
    expect(systemLevels(stats({})).overall).toBe('ok');
  });

  it('warns as the Pi heats towards its throttling point, alerts at it', () => {
    expect(systemLevels(stats({ temperatureC: 72 })).temperature).toBe('warn');
    expect(systemLevels(stats({ temperatureC: 81 })).overall).toBe('alert');
  });

  it('treats under-voltage as an alert and throttling as a warning', () => {
    expect(systemLevels(stats({ power: { underVoltage: true, throttled: true, everUnderVoltage: true } })).power).toBe('alert');
    expect(systemLevels(stats({ power: { underVoltage: false, throttled: true, everUnderVoltage: false } })).overall).toBe('warn');
  });

  it('ignores readings the device does not have', () => {
    expect(systemLevels(stats({ temperatureC: null, power: null, cpuPercent: null })).overall).toBe('ok');
  });
});

describe('formatDeviceTemp', () => {
  it('follows the household unit', () => {
    expect(formatDeviceTemp(52.4, 'C')).toBe('52°C');
    expect(formatDeviceTemp(52.4, 'F')).toBe('126°F');
  });
});
