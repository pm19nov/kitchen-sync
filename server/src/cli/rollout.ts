/**
 * Used by deploy/activate.sh while switching releases (see ../release.ts).
 *
 *   node rollout.js display-alive                              exit 0 if a screen is drawing now, 1 if not
 *   node rollout.js wait --release <id> --since <ms> [--display]  exit 0 once <id> runs well, 1 if it doesn't
 *
 * Env (also read from .env, in the current folder): PORT (default 8787).
 */
import { loadEnv } from '../env.js';
import { assessRollout, DEFAULT_ROLLOUT, displayIsAlive, initialRollout, type RolloutHealth } from '../release.js';

loadEnv('.env', () => {});
const port = Number(process.env.PORT ?? 8787);
const args = process.argv.slice(2);
const arg = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

async function health(): Promise<RolloutHealth | null> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(4_000) });
    return res.ok ? ((await res.json()) as RolloutHealth) : null;
  } catch {
    return null;
  }
}

if (args[0] === 'display-alive') {
  process.exit(displayIsAlive(await health()) ? 0 : 1);
} else if (args[0] === 'wait') {
  const release = arg('--release');
  const since = Number(arg('--since') ?? Date.now());
  if (!release) {
    console.error('usage: rollout.js wait --release <id> --since <ms> [--display]');
    process.exit(2);
  }
  const opts = { ...DEFAULT_ROLLOUT, release, needDisplay: args.includes('--display') };
  let state = initialRollout(since);
  let said = '';
  for (;;) {
    const r = assessRollout(await health(), state, Date.now(), opts);
    state = r.state;
    if (r.verdict.status === 'healthy') process.exit(0);
    if (r.verdict.status === 'failed') {
      console.error(`✗ ${r.verdict.reason}`);
      process.exit(1);
    }
    if (r.verdict.detail !== said) console.log(`  … ${(said = r.verdict.detail)}`);
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
} else {
  console.error('usage: rollout.js display-alive | wait --release <id> --since <ms> [--display]');
  process.exit(2);
}
