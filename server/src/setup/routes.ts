/**
 * Setup routes on the main (local) server: the display asks whether setup is active and shows the QR code;
 * `npm run setup` starts a session. Plus the small server used on first run, before anything is configured.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { quietRequests, registerHeartbeat, startedAt } from '../app.js';
import type { SetupManager } from './setup.js';

const isLoopback = (ip: string) => ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';

export function registerSetupRoutes(app: FastifyInstance, setup: SetupManager): void {
  app.get('/api/setup', async () => setup.status());

  app.get('/api/setup/qr.svg', async (_req, reply) => {
    const svg = await setup.qrSvg();
    if (!svg) return reply.code(404).send({ error: 'setup is not active' });
    return reply.type('image/svg+xml').header('cache-control', 'no-store').send(svg);
  });

  // Only from this device itself (the `npm run setup` command), even if HOST exposes the server to the network.
  app.post('/api/setup/start', async (req, reply) => {
    if (!isLoopback(req.ip)) return reply.code(403).send({ error: 'only from this device' });
    return setup.start('requested');
  });
}

/**
 * First run (no location yet): serve the display, which shows the QR code, plus health and heartbeat so the
 * watchdog leaves it alone. Everything else waits for setup.
 */
export async function buildSetupOnlyApp({
  staticDir,
  setup,
  logger = false,
}: {
  staticDir: string;
  setup: SetupManager;
  logger?: boolean | { level: string };
}): Promise<FastifyInstance> {
  const app = Fastify({ logger, logController: quietRequests() });
  app.addHook('onSend', async (req, reply) => {
    if (req.url.startsWith('/api/')) reply.header('cache-control', 'no-store');
  });
  const display = registerHeartbeat(app);
  registerSetupRoutes(app, setup);
  app.get('/api/health', async () => ({
    ok: false,
    setup: setup.status().active,
    uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
    memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
    display: display(),
    sources: [],
  }));
  app.get('/api/*', async (_req, reply) => reply.code(503).send({ error: 'Ourglass is not set up yet: scan the QR code on the screen' }));
  if (existsSync(path.join(staticDir, 'index.html'))) await app.register(fastifyStatic, { root: staticDir });
  return app;
}
