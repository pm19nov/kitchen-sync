import { describe, expect, it } from 'vitest';
import { OK_AGAIN_MS, setupKey } from '../shared/remote.js';

const idle = { active: false, reason: null } as const;
const requested = { active: true, reason: 'requested' } as const;
const firstRun = { active: true, reason: 'first-run' } as const;

describe('changing settings from the TV remote', () => {
  it('needs OK twice: the first asks, the second (in time) opens setup', () => {
    expect(setupKey('Enter', idle, 0, 1_000)).toBe('arm');
    expect(setupKey('Enter', idle, 1_000 + OK_AGAIN_MS, 1_000 + OK_AGAIN_MS)).toBe('open');
    // Too late: it asks again instead.
    expect(setupKey('Enter', idle, 1_000 + OK_AGAIN_MS, 1_001 + OK_AGAIN_MS)).toBe('arm');
    expect(setupKey('Select', idle, 0, 1_000)).toBe('arm');
  });

  it('ignores every other key', () => {
    for (const key of ['ArrowLeft', 'ArrowDown', 'Escape', 'a', 'Unidentified']) expect(setupKey(key, idle, 9_999, 1_000)).toBeNull();
  });

  it('Back closes a session opened from the remote, but never first-run setup', () => {
    for (const key of ['Escape', 'BrowserBack', 'GoBack']) expect(setupKey(key, requested, 0, 1_000)).toBe('close');
    expect(setupKey('Escape', firstRun, 0, 1_000)).toBeNull();
    // OK while the QR code shows does nothing (no second session).
    expect(setupKey('Enter', requested, 9_999, 1_000)).toBeNull();
  });
});
