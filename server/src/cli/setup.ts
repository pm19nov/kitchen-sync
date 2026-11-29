/**
 * Opens the phone settings page again: the screen shows a QR code for 30 minutes (or until you save).
 *
 *   npm run setup
 */
import { loadEnv } from '../env.js';

loadEnv();
const port = Number(process.env.PORT) || 8787;
try {
  const res = await fetch(`http://127.0.0.1:${port}/api/setup/start`, { method: 'POST', signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `the server answered ${res.status}`);
  const status = (await res.json()) as { url: string | null };
  console.log('✓ Setup is open: scan the QR code on the screen with your phone (same Wi-Fi).');
  if (status.url) console.log(`  Or open this on your phone: ${status.url}`);
  console.log('  It closes when you save, or after 30 minutes.');
} catch (err) {
  console.error(`✗ Could not reach Ourglass on port ${port}. Is it running? (${err instanceof Error ? err.message : err})`);
  process.exit(1);
}
