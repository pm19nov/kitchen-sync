/**
 * Health of the device the server runs on (the Raspberry Pi): CPU, memory, SoC temperature and the
 * firmware's under-voltage / throttling flags. Sampled every 10 s in the background from /proc and /sys
 * (no processes spawned, a few small file reads), so asking for it is free.
 *
 * Works on any OS: where a reading isn't available (no thermal zone on a Mac, no Pi firmware), it is null.
 */
import { execFile } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import os from 'node:os';
import type { SystemStats } from '../../shared/types.js';

export interface CpuTimes {
  idle: number;
  total: number;
}

/** Sums os.cpus() times over all cores. */
export function cpuTimes(cpus: readonly os.CpuInfo[]): CpuTimes {
  let idle = 0;
  let total = 0;
  for (const { times } of cpus) {
    idle += times.idle;
    total += times.user + times.nice + times.sys + times.idle + times.irq;
  }
  return { idle, total };
}

/** Busy share between two samples, 0–100; null if no time passed (or the counters went backwards). */
export function cpuPercent(prev: CpuTimes, next: CpuTimes): number | null {
  const total = next.total - prev.total;
  const idle = next.idle - prev.idle;
  if (total <= 0 || idle < 0) return null;
  return Math.round(Math.min(100, Math.max(0, (1 - idle / total) * 100)));
}

/** Total and available memory from /proc/meminfo, in MB. "Available" counts reclaimable cache (unlike "free"). */
export function parseMeminfo(text: string): { totalMb: number; availableMb: number } | null {
  const kb = (key: string) => {
    const m = new RegExp(`^${key}:\\s+(\\d+)\\s*kB`, 'm').exec(text);
    return m ? Number(m[1]) : null;
  };
  const total = kb('MemTotal');
  const available = kb('MemAvailable');
  if (!total || available === null) return null;
  return { totalMb: Math.round(total / 1024), availableMb: Math.round(available / 1024) };
}

/** "47236\n" (millidegrees, Linux thermal zone) → 47.2 °C. Nonsense readings are dropped. */
export function parseThermal(text: string): number | null {
  const milli = Number(text.trim());
  if (!Number.isFinite(milli)) return null;
  const c = milli / 1000;
  return c > -40 && c < 150 ? Math.round(c * 10) / 10 : null;
}

/**
 * Raspberry Pi firmware flags, as "0x50005" or "throttled=0x50005".
 * Bit 0 under-voltage now, 1 frequency capped, 2 throttled, 3 soft temperature limit; bit 16 under-voltage
 * has happened since boot. A weak power supply (bit 0/16) is the classic cause of Pi crashes and SD-card damage.
 */
export function parseThrottled(text: string): SystemStats['power'] {
  const m = /(?:throttled=)?(0x[0-9a-f]+|\d+)/i.exec(text.trim());
  if (!m) return null;
  const bits = Number(m[1]);
  if (!Number.isFinite(bits)) return null;
  return {
    underVoltage: (bits & 0x1) !== 0,
    throttled: (bits & 0xe) !== 0,
    everUnderVoltage: (bits & 0x10000) !== 0,
  };
}

export interface SystemProbe {
  read(file: string): Promise<string>;
  list(dir: string): Promise<string[]>;
  /** Runs a command and returns its output (rejects if it is missing or fails). */
  run(cmd: string, args: string[]): Promise<string>;
  cpus(): os.CpuInfo[];
  totalmem(): number;
  freemem(): number;
  loadavg(): number[];
  uptime(): number;
  now(): number;
}

export const realProbe: SystemProbe = {
  read: (file) => readFile(file, 'utf8'),
  list: (dir) => readdir(dir),
  run: (cmd, args) =>
    new Promise((resolve, reject) =>
      execFile(cmd, args, { timeout: 3000, encoding: 'utf8' }, (err, out) => (err ? reject(err) : resolve(out))),
    ),
  cpus: () => os.cpus(),
  totalmem: () => os.totalmem(),
  freemem: () => os.freemem(),
  loadavg: () => os.loadavg(),
  uptime: () => os.uptime(),
  now: () => Date.now(),
};

const THERMAL = '/sys/class/thermal/thermal_zone0/temp';
const MEMINFO = '/proc/meminfo';
/** Older Raspberry Pi OS exposes the firmware flags here (same value as `vcgencmd get_throttled`). */
const THROTTLED = '/sys/devices/platform/soc/soc:firmware/get_throttled';
const HWMON = '/sys/class/hwmon';
/** `vcgencmd` starts a process: ask at most this often (the flags change slowly). */
const VCGENCMD_EVERY_MS = 60_000;

export class SystemMonitor {
  private prevCpu: CpuTimes | null = null;
  private latest: SystemStats | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Files that don't exist on this machine are not read again. */
  private readonly missing = new Set<string>();
  /** The kernel's Raspberry Pi under-voltage sensor (hwmon "rpi_volt"), found once: undefined = not looked yet. */
  private voltAlarm: string | null | undefined;
  private vcgencmd: { at: number; power: SystemStats['power'] } | null = null;
  private vcgencmdMissing = false;

  constructor(private readonly probe: SystemProbe = realProbe) {}

  /** Starts background sampling (the timer never keeps the process alive). */
  start(intervalMs = 10_000): this {
    void this.sample();
    this.timer = setInterval(() => void this.sample(), intervalMs);
    this.timer.unref();
    return this;
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** The most recent sample (taking one now if there is none yet). */
  async current(): Promise<SystemStats> {
    return this.latest ?? this.sample();
  }

  async sample(): Promise<SystemStats> {
    const p = this.probe;
    const cpu = cpuTimes(p.cpus());
    const cpuPct = this.prevCpu ? cpuPercent(this.prevCpu, cpu) : null;
    this.prevCpu = cpu;

    const [meminfo, thermal, throttled] = await Promise.all([this.tryRead(MEMINFO), this.tryRead(THERMAL), this.tryRead(THROTTLED)]);
    const mem = (meminfo ? parseMeminfo(meminfo) : null) ?? {
      totalMb: Math.round(p.totalmem() / 1024 / 1024),
      availableMb: Math.round(p.freemem() / 1024 / 1024),
    };
    const usedMb = Math.max(0, mem.totalMb - mem.availableMb);

    const stats: SystemStats = {
      cpuPercent: cpuPct ?? this.latest?.cpuPercent ?? null,
      memoryPercent: mem.totalMb > 0 ? Math.round((usedMb / mem.totalMb) * 100) : null,
      memoryUsedMb: mem.totalMb > 0 ? usedMb : null,
      memoryTotalMb: mem.totalMb > 0 ? mem.totalMb : null,
      temperatureC: thermal ? parseThermal(thermal) : null,
      power: await this.power(throttled),
      load1: Math.round((p.loadavg()[0] ?? 0) * 100) / 100,
      uptimeSeconds: Math.round(p.uptime()),
      sampledAt: new Date(p.now()).toISOString(),
    };
    this.latest = stats;
    return stats;
  }

  /**
   * Under-voltage and throttling. Where they live depends on the OS version: the firmware file (older Raspberry Pi OS),
   * else `vcgencmd get_throttled` (cached for a minute), plus the kernel's under-voltage alarm (rpi_volt), which is
   * live. Null on machines that have none of them.
   */
  private async power(throttledFile: string | null): Promise<SystemStats['power']> {
    let power = throttledFile ? parseThrottled(throttledFile) : null;
    if (!power && !this.vcgencmdMissing) {
      const now = this.probe.now();
      if (!this.vcgencmd || now - this.vcgencmd.at >= VCGENCMD_EVERY_MS) {
        try {
          this.vcgencmd = { at: now, power: parseThrottled(await this.probe.run('vcgencmd', ['get_throttled'])) };
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code === 'ENOENT') this.vcgencmdMissing = true;
          this.vcgencmd = { at: now, power: null };
        }
      }
      power = this.vcgencmd.power;
    }
    const alarm = await this.underVoltageAlarm();
    if (alarm === null) return power;
    return {
      underVoltage: alarm || (power?.underVoltage ?? false),
      throttled: power?.throttled ?? false,
      everUnderVoltage: alarm || (power?.everUnderVoltage ?? false),
    };
  }

  /** True/false from the rpi_volt sensor's alarm, or null where there is no such sensor. */
  private async underVoltageAlarm(): Promise<boolean | null> {
    if (this.voltAlarm === undefined) {
      this.voltAlarm = null;
      try {
        for (const dir of await this.probe.list(HWMON)) {
          const name = (await this.tryRead(`${HWMON}/${dir}/name`))?.trim();
          if (name === 'rpi_volt') this.voltAlarm = `${HWMON}/${dir}/in0_lcrit_alarm`;
        }
      } catch {
        // No hwmon (macOS): nothing to watch.
      }
    }
    if (!this.voltAlarm) return null;
    const value = await this.tryRead(this.voltAlarm);
    return value === null ? null : value.trim() === '1';
  }

  private async tryRead(file: string): Promise<string | null> {
    if (this.missing.has(file)) return null;
    try {
      return await this.probe.read(file);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'EACCES' || code === 'ENOTDIR') this.missing.add(file);
      return null;
    }
  }
}
