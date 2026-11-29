import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assessRollout,
  currentRelease,
  displayIsAlive,
  initialRollout,
  type RolloutHealth,
  type RolloutOptions,
  type RolloutState,
} from '../server/src/release.js';

const S = 1000;
const T0 = 1_000_000_000;
const OPTS: RolloutOptions = { release: 'v2', needDisplay: true, startSeconds: 60, stableSeconds: 20, timeoutSeconds: 180 };

const up = (uptime: number, display: RolloutHealth['display'] = null, release: string | null = 'v2'): RolloutHealth => ({
  release,
  uptimeSeconds: uptime,
  display,
});

/** Runs checks at the given seconds after the switch; returns the last verdict. */
function run(checks: [number, RolloutHealth | null][], opts = OPTS) {
  let state: RolloutState = initialRollout(T0);
  let verdict;
  for (const [t, h] of checks) ({ state, verdict } = assessRollout(h, state, T0 + t * S, opts));
  return verdict!;
}

describe('rollout', () => {
  it('is healthy once the new server has stayed up and the screen has reloaded onto it', () => {
    expect(
      run([
        [2, null],
        [4, up(1)],
        [30, up(27)],
        [70, up(67, { lastSeenSecondsAgo: 3, uptimeSeconds: 8 })],
      ]),
    ).toEqual({ status: 'healthy' });
  });

  it('keeps waiting while the screen still runs the old page', () => {
    // The old page keeps sending heartbeats, but its uptime is from before the switch.
    expect(
      run([
        [4, up(1)],
        [30, up(27, { lastSeenSecondsAgo: 5, uptimeSeconds: 40_000 })],
      ]).status,
    ).toBe('waiting');
  });

  it('only needs the server when no screen was drawing before', () => {
    expect(
      run(
        [
          [4, up(1)],
          [30, up(27)],
        ],
        { ...OPTS, needDisplay: false },
      ),
    ).toEqual({ status: 'healthy' });
  });

  it('does not count the old process, which answers until it is restarted', () => {
    expect(
      run(
        [
          [1, up(40_000, null, 'v1')],
          [30, up(40_030, null, 'v1')],
        ],
        { ...OPTS, needDisplay: false },
      ).status,
    ).toBe('waiting');
  });

  it('requires a stable server: a restart starts the count again', () => {
    expect(
      run(
        [
          [4, up(1)],
          [20, up(17)],
          [26, up(2)],
        ],
        { ...OPTS, needDisplay: false },
      ).status,
    ).toBe('waiting');
  });

  it('fails a crash loop', () => {
    expect(
      run([
        [4, up(3)],
        [10, up(1)],
        [14, null],
        [20, up(1)],
      ]),
    ).toEqual({ status: 'failed', reason: 'the new server keeps restarting' });
  });

  it('fails a server that never answers within a minute (one that crashes at start)', () => {
    expect(
      run([
        [4, null],
        [58, null],
      ]).status,
    ).toBe('waiting');
    expect(
      run([
        [4, null],
        [61, null],
      ]),
    ).toEqual({ status: 'failed', reason: 'the server is not answering after 61 s' });
    expect(
      run([
        [4, up(9_000, null, 'v1')],
        [61, up(9_057, null, 'v1')],
      ]),
    ).toEqual({
      status: 'failed',
      reason: 'the server still runs v1 after 61 s',
    });
  });

  it('fails when the screen does not come back within the timeout', () => {
    expect(
      run([
        [4, up(1)],
        [181, up(178, { lastSeenSecondsAgo: 5, uptimeSeconds: 40_000 })],
      ]),
    ).toEqual({
      status: 'failed',
      reason: 'the screen did not come back on the new version after 181 s',
    });
  });

  it('sees a screen as alive only if it checked in recently', () => {
    expect(displayIsAlive(up(10, { lastSeenSecondsAgo: 20, uptimeSeconds: 100 }))).toBe(true);
    expect(displayIsAlive(up(10, { lastSeenSecondsAgo: 600, uptimeSeconds: 100 }))).toBe(false);
    expect(displayIsAlive(up(10))).toBe(false);
    expect(displayIsAlive(null)).toBe(false);
  });
});

describe('currentRelease', () => {
  const pkg = () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'ourglass-release-'));
    writeFileSync(path.join(dir, 'package.json'), '{}');
    mkdirSync(path.join(dir, 'dist', 'node'), { recursive: true });
    return dir;
  };

  it('reads RELEASE next to the package.json above the running code', () => {
    const dir = pkg();
    writeFileSync(path.join(dir, 'RELEASE'), '20261129-104500-3d72598\n');
    expect(currentRelease(path.join(dir, 'dist', 'node'))).toBe('20261129-104500-3d72598');
  });

  it('is null in a plain checkout or for a malformed id', () => {
    const dir = pkg();
    expect(currentRelease(path.join(dir, 'dist', 'node'))).toBeNull();
    writeFileSync(path.join(dir, 'RELEASE'), '../../etc');
    expect(currentRelease(dir)).toBeNull();
  });
});
