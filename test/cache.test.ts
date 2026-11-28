import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CachedSource, SourceUnavailableError } from '../server/src/cache.js';

const parse = (raw: unknown) => {
  if (typeof raw !== 'number') throw new Error('not a number');
  return raw;
};

let dir: string;
let file: string;
let clock: number;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'kitchen-sync-cache-'));
  file = path.join(dir, 'sub', 'value.json');
  clock = 1_000_000;
});
afterEach(() => rm(dir, { recursive: true, force: true }));

function source(fetch: () => Promise<number>, f: string | null = file) {
  return new CachedSource<number>({ name: 'test', file: f, ttlMs: 1000, retryAfterMs: 500, fetch, parse, now: () => clock });
}

describe('CachedSource', () => {
  it('serves from memory while fresh', async () => {
    let calls = 0;
    const s = source(async () => ++calls);
    expect((await s.get()).data).toBe(1);
    clock += 999;
    expect((await s.get()).data).toBe(1);
    clock += 1;
    expect((await s.get()).data).toBe(2);
  });

  it('keeps serving the last good value, marked stale, when a refresh fails', async () => {
    let fail = false;
    const s = source(async () => {
      if (fail) throw new Error('offline');
      return 42;
    });
    await s.get();
    fail = true;
    clock += 5000;
    const r = await s.get();
    expect(r).toMatchObject({ data: 42, stale: true });
    expect(s.status().lastError).toBe('offline');

    fail = false;
    clock += 500;
    expect(await s.get()).toMatchObject({ data: 42, stale: false });
  });

  it('backs off after a failure instead of retrying on every request', async () => {
    let calls = 0;
    const s = source(async () => {
      calls++;
      throw new Error('down');
    });
    await expect(s.get()).rejects.toBeInstanceOf(SourceUnavailableError);
    await expect(s.get()).rejects.toThrow('down');
    expect(calls).toBe(1);
    clock += 500;
    await expect(s.get()).rejects.toThrow();
    expect(calls).toBe(2);
  });

  it('shares one in-flight refresh between concurrent callers', async () => {
    let calls = 0;
    const s = source(async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 10));
      return 7;
    });
    const results = await Promise.all([s.get(), s.get(), s.get()]);
    expect(results.map((r) => r.data)).toEqual([7, 7, 7]);
    expect(calls).toBe(1);
  });

  it('survives a synchronous throw from the fetcher', async () => {
    let calls = 0;
    const s = source((() => {
      calls++;
      throw new Error('sync boom');
    }) as () => Promise<number>);
    await expect(s.get()).rejects.toThrow('sync boom');
    clock += 500;
    await expect(s.get()).rejects.toThrow('sync boom');
    expect(calls).toBe(2);
  });

  it('persists to disk and restores after a restart with no network', async () => {
    await source(async () => 99).get();
    const saved = JSON.parse(await readFile(file, 'utf8'));
    expect(saved).toEqual({ fetchedAt: 1_000_000, data: 99 });

    clock += 60_000;
    const offline = source(async () => {
      throw new Error('no network');
    });
    const r = await offline.get();
    expect(r).toMatchObject({ data: 99, stale: true, fetchedAt: new Date(1_000_000).toISOString() });
  });

  it('uses a fresh disk copy without fetching', async () => {
    await source(async () => 5).get();
    let calls = 0;
    const restarted = source(async () => ++calls);
    expect((await restarted.get()).data).toBe(5);
    expect(calls).toBe(0);
  });

  it('ignores a corrupt cache file', async () => {
    await source(async () => 1).get();
    await writeFile(file, '{"fetchedAt": 1, "data": "oops"');
    const errors: string[] = [];
    const s = new CachedSource<number>({
      name: 'test',
      file,
      ttlMs: 1000,
      retryAfterMs: 500,
      parse,
      now: () => clock,
      fetch: async () => 3,
      onError: (msg) => errors.push(msg),
    });
    expect((await s.get()).data).toBe(3);
    expect(errors).toEqual(['test: ignoring corrupt cache file']);
  });

  it('ignores a cache file that fails validation', async () => {
    await writeFile(path.join(dir, 'bad.json'), JSON.stringify({ fetchedAt: clock, data: 'nope' }));
    const s = source(async () => 8, path.join(dir, 'bad.json'));
    expect((await s.get()).data).toBe(8);
  });

  it('abandons a refresh that hangs, and recovers on the next try', async () => {
    let hang = true;
    const errors: string[] = [];
    const s = new CachedSource<number>({
      name: 'test',
      file: null,
      ttlMs: 1000,
      retryAfterMs: 500,
      parse,
      now: () => clock,
      timeoutMs: 20,
      fetch: () => (hang ? new Promise<number>(() => {}) : Promise.resolve(4)),
      onError: (msg) => errors.push(msg),
    });
    await expect(s.get()).rejects.toThrow('timed out');
    expect(errors).toEqual(['test: refresh failed']);
    hang = false;
    clock += 500;
    expect((await s.get()).data).toBe(4);
  });

  it('answers with the data it has while a slow refresh carries on', async () => {
    let calls = 0;
    let release: (v: number) => void = () => {};
    const s = new CachedSource<number>({
      name: 'test',
      file: null,
      ttlMs: 1000,
      retryAfterMs: 500,
      parse,
      now: () => clock,
      maxWaitMs: 10,
      fetch: () => (++calls === 1 ? Promise.resolve(1) : new Promise<number>((r) => (release = r))),
    });
    expect((await s.get()).data).toBe(1);
    clock += 1000;
    expect(await s.get()).toMatchObject({ data: 1, stale: false });
    release(2);
    await new Promise((r) => setTimeout(r, 0));
    expect((await s.get()).data).toBe(2);
    expect(calls).toBe(2);
  });
});
