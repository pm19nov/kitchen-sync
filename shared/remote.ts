/**
 * Changing settings from the TV remote: press OK, then OK again within a few seconds, and the phone-setup QR code
 * appears. Back closes it again. Two presses, so a stray OK never covers the screen.
 *
 * On a Raspberry Pi the TV remote's OK and Back arrive as Enter and Escape (deploy/ourglass-remote.hwdb); a keyboard
 * or a USB/Bluetooth remote sends them directly.
 */

/** How long the first OK waits for the second. */
export const OK_AGAIN_MS = 5_000;

const OK_KEYS = new Set(['Enter', 'Select']);
const BACK_KEYS = new Set(['Escape', 'BrowserBack', 'GoBack']);

export interface SetupState {
  active: boolean;
  reason: 'first-run' | 'requested' | null;
}

/**
 * What a key press means for setup: `arm` (first OK: ask for a second), `open` (second OK in time), `close` (Back
 * while a requested session shows), or null (nothing to do with setup).
 */
export function setupKey(key: string, setup: SetupState, armedUntil: number, now: number): 'arm' | 'open' | 'close' | null {
  if (setup.active) return BACK_KEYS.has(key) && setup.reason === 'requested' ? 'close' : null;
  if (!OK_KEYS.has(key)) return null;
  return now <= armedUntil ? 'open' : 'arm';
}
