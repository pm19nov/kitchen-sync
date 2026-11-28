/**
 * Watchdog runner (a systemd user service on the Pi, see deploy/). Every 15 s it asks the server for
 * /api/health and restarts the server or the browser when they are running but no longer working.
 *
 *   node dist/node/server/src/cli/watchdog.js            act (systemctl --user restart …)
 *   node dist/node/server/src/cli/watchdog.js --dry-run  only log what it would do (for testing on a Mac)
 *
 * Env (also read from .env): PORT (default 8787), WATCHDOG_SERVER_UNIT (kitchen-sync.service), WATCHDOG_KIOSK_UNIT (kitchen-sync-kiosk.service).
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { loadEnv } from '../env.js';
import { decide, type HealthSnapshot, initialWatchState } from '../watchdog.js';

// The server's port lives in .env; without this a custom PORT would make every check fail.
loadEnv();

const run = promisify(execFile);
const dryRun = process.argv.includes('--dry-run');
const port = Number(process.env.PORT ?? 8787);
const units = {
  'restart-server': process.env.WATCHDOG_SERVER_UNIT ?? 'kitchen-sync.service',
  'restart-kiosk': process.env.WATCHDOG_KIOSK_UNIT ?? 'kitchen-sync-kiosk.service',
} as const;
const CHECK_EVERY_MS = 15_000;

async function health(): Promise<HealthSnapshot | null> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(5_000) });
    if (!res.ok) return null;
    const body = (await res.json()) as HealthSnapshot;
    return typeof body.uptimeSeconds === 'number' ? body : null;
  } catch {
    return null;
  }
}

let state = initialWatchState(Date.now());
const log = (msg: string) => console.log(`[watchdog] ${msg}`);
log(`watching http://127.0.0.1:${port}${dryRun ? ' (dry run)' : ''}`);

async function check(): Promise<void> {
  const result = decide(await health(), state, Date.now());
  state = result.state;
  if (result.action === 'none') {
    if (result.reason !== 'healthy') log(result.reason);
    return;
  }
  const unit = units[result.action];
  log(`${result.reason} → restarting ${unit}`);
  if (dryRun) return;
  try {
    await run('systemctl', ['--user', 'restart', unit], { timeout: 30_000 });
  } catch (err) {
    log(`could not restart ${unit}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

const loop = async () => {
  await check().catch((err) => log(`check failed: ${String(err)}`));
  setTimeout(loop, CHECK_EVERY_MS);
};
void loop();
