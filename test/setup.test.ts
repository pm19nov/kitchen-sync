import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseEnv, quote, updateEnvText, writeEnvFile } from '../server/src/setup/envfile.js';
import { applyChanges, lanAddress, publicSettings, SetupManager } from '../server/src/setup/setup.js';

const ENV = `# Ourglass settings
PORT=8787
LATITUDE=
LONGITUDE=
NAME_YOU=You
PHOTOS_ALBUM_URL=""
ICLOUD_YOU_USER=
ICLOUD_YOU_APP_PASSWORD=
CALENDAR_FEED_SCHOOL="family|https://example.com/school.ics"
`;

describe('.env editing', () => {
  it('updates in place, keeps comments and order, appends new settings, clears removed ones', () => {
    const text = updateEnvText(ENV, { LATITUDE: '40.68', NAME_YOU: 'Asha', CALENDAR_FEED_SCHOOL: null, TEMPERATURE_UNIT: 'celsius' });
    expect(text.split('\n').slice(0, 4)).toEqual(['# Ourglass settings', 'PORT=8787', 'LATITUDE="40.68"', 'LONGITUDE=']);
    expect(text).toContain('NAME_YOU="Asha"');
    expect(text).toContain('CALENDAR_FEED_SCHOOL=\n');
    expect(text).toMatch(/# Added by Ourglass setup\nTEMPERATURE_UNIT="celsius"\n$/);
    expect(parseEnv(text)).toMatchObject({ LATITUDE: '40.68', NAME_YOU: 'Asha', CALENDAR_FEED_SCHOOL: '', TEMPERATURE_UNIT: 'celsius' });
  });

  it('round-trips links with # through Node’s own parser', () => {
    const link = 'https://www.icloud.com/sharedalbum/' + '#Bxample0token';
    expect(parseEnv(updateEnvText('', { PHOTOS_ALBUM_URL: link })).PHOTOS_ALBUM_URL).toBe(link);
  });

  it('refuses values or keys that could break out of their line', () => {
    expect(() => quote('a"b')).toThrow();
    expect(() => quote('a\nEVIL=1')).toThrow();
    expect(() => updateEnvText('', { 'evil key': 'x' })).toThrow();
  });

  it('writes atomically, readable by the owner only', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ourglass-env-'));
    const file = path.join(dir, '.env');
    await writeEnvFile(file, 'A="1"\n');
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    await rm(dir, { recursive: true, force: true });
  });
});

describe('what the phone may see and change', () => {
  it('never reveals secrets, only whether they are set', () => {
    const env = { ...parseEnv(ENV), ICLOUD_YOU_APP_PASSWORD: 'abcd-efgh-ijkl-mnop', PHOTOS_ALBUM_URL: 'https://x', PORT: '8787' };
    const pub = publicSettings(env);
    expect(JSON.stringify(pub)).not.toContain('abcd-efgh');
    expect(JSON.stringify(pub)).not.toContain('school.ics');
    expect(pub.secretsSet.sort()).toEqual(['CALENDAR_FEED_SCHOOL', 'ICLOUD_YOU_APP_PASSWORD', 'PHOTOS_ALBUM_URL']);
    expect(pub.feeds).toEqual(['CALENDAR_FEED_SCHOOL']);
    expect(pub.values).not.toHaveProperty('PORT'); // not editable from the phone
  });

  it('validates the result exactly like startup, and names the problem', () => {
    expect(applyChanges(ENV, { LATITUDE: '40.68', LONGITUDE: '-73.94' })).toHaveProperty('text');
    const bad = applyChanges(ENV, {
      LATITUDE: '40.68',
      LONGITUDE: '-73.94',
      ICLOUD_YOU_USER: 'a@icloud.com',
      ICLOUD_YOU_APP_PASSWORD: 'myRealPassword',
    });
    expect('problems' in bad && bad.problems.join(' ')).toMatch(/app-specific/);
    expect('problems' in bad && bad.problems.join(' ')).not.toContain('myRealPassword');
  });

  it("shows a link's skip list (not secret) without listing it as a link", () => {
    const pub = publicSettings({ ...parseEnv(ENV), CALENDAR_SKIP_SCHOOL: 'birthday' });
    expect(pub.values.CALENDAR_SKIP_SCHOOL).toBe('birthday');
    expect(pub.feeds).toEqual(['CALENDAR_FEED_SCHOOL']);
  });

  it('refuses settings the phone has no business changing', () => {
    const r = applyChanges(ENV, { HOST: '0.0.0.0', DATA_DIR: '/' });
    expect('problems' in r && r.problems[0]).toMatch(/HOST, DATA_DIR/);
  });

  it('finds the Wi-Fi address a phone can reach', () => {
    const lo = { address: '127.0.0.1', family: 'IPv4', internal: true } as const;
    const wifi = { address: '192.168.1.42', family: 'IPv4', internal: false } as const;
    const docker = { address: '172.17.0.1', family: 'IPv4', internal: false } as const;
    const ifs = { lo: [lo], docker0: [docker], wlan0: [wifi] } as unknown as Parameters<typeof lanAddress>[0];
    expect(lanAddress(ifs, 'pi')).toBe('192.168.1.42');
    expect(lanAddress({ lo: [lo] } as unknown as Parameters<typeof lanAddress>[0], 'kitchenpi')).toBe('kitchenpi.local');
  });
});

describe('SetupManager', () => {
  let dir: string;
  let envFile: string;
  let saved = 0;
  let setup: SetupManager;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'ourglass-setup-'));
    envFile = path.join(dir, '.env');
    await writeFile(
      envFile,
      ENV.replace('ICLOUD_YOU_APP_PASSWORD=', 'ICLOUD_YOU_APP_PASSWORD=abcd-efgh-ijkl-mnop').replace(
        'ICLOUD_YOU_USER=',
        'ICLOUD_YOU_USER=me@icloud.com',
      ),
    );
    saved = 0;
    setup = new SetupManager({ envFile, port: 0, onSaved: () => saved++ });
  });
  afterEach(async () => {
    await setup.stop();
    await rm(dir, { recursive: true, force: true });
  });

  const local = (url: string) => url.replace(/^http:\/\/[^:/]+/, 'http://127.0.0.1');

  it('hides everything without the code from the QR', async () => {
    const { url } = await setup.start('first-run', '127.0.0.1');
    const base = local(url!).replace(/\?t=.*/, '');
    expect((await fetch(base)).status).toBe(404);
    expect((await fetch(`${base}?t=wrong`)).status).toBe(404);
    expect((await fetch(base, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } })).status).toBe(404);
  });

  it('serves the page with a strict policy and without secrets', async () => {
    const { url } = await setup.start('first-run', '127.0.0.1');
    const res = await fetch(local(url!));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-security-policy')).toMatch(/default-src 'none'.*script-src 'nonce-/);
    const html = await res.text();
    expect(html).toContain('Welcome to Ourglass');
    expect(html).toContain('me@icloud.com'); // the account name may be shown to the person setting up
    expect(html).not.toContain('abcd-efgh-ijkl-mnop');
    expect(html).not.toContain('school.ics');
  });

  it('saves valid settings once (0600), then closes; the code cannot be reused', async () => {
    const { url } = await setup.start('first-run', '127.0.0.1');
    const post = (changes: object) =>
      fetch(local(url!), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ changes }) });

    const bad = await post({ LATITUDE: '400', LONGITUDE: '1' });
    expect(bad.status).toBe(400);
    expect((await bad.json()).problems.join(' ')).toMatch(/LATITUDE/);

    const ok = await post({ LATITUDE: '40.68', LONGITUDE: '-73.94', TIMEZONE: 'America/New_York', LOCATION_NAME: 'Brooklyn' });
    expect(ok.status).toBe(200);
    const env = parseEnv(await readFile(envFile, 'utf8'));
    expect(env).toMatchObject({ LATITUDE: '40.68', LOCATION_NAME: 'Brooklyn', ICLOUD_YOU_APP_PASSWORD: 'abcd-efgh-ijkl-mnop' });
    expect((await stat(envFile)).mode & 0o777).toBe(0o600);
    expect(setup.status().active).toBe(false);
    expect((await post({ NAME_YOU: 'again' })).status).toBe(404);
    await new Promise((r) => setTimeout(r, 400));
    expect(saved).toBe(1);
  });

  it('ends a requested session after 30 minutes', async () => {
    let clock = 1_000;
    setup = new SetupManager({ envFile, port: 0, onSaved: () => {}, now: () => clock });
    await setup.start('requested', '127.0.0.1');
    expect(setup.status().active).toBe(true);
    clock += 31 * 60_000;
    expect(setup.status().active).toBe(false);
  });

  it('draws the QR code for the current session only', async () => {
    expect(await setup.qrSvg()).toBeNull();
    await setup.start('requested', '127.0.0.1');
    expect(await setup.qrSvg()).toMatch(/^<svg/);
  });
});

describe('setup routes on the local server', () => {
  it('reports status, serves the QR code, and only starts a session from this device', async () => {
    const { buildSetupOnlyApp } = await import('../server/src/setup/routes.js');
    const dir = await mkdtemp(path.join(tmpdir(), 'ourglass-routes-'));
    const setup = new SetupManager({ envFile: path.join(dir, '.env'), port: 0, onSaved: () => {} });
    const app = await buildSetupOnlyApp({ staticDir: '/nonexistent', setup });
    try {
      expect((await app.inject('/api/setup')).json()).toEqual({ active: false, reason: null, url: null });
      expect((await app.inject('/api/setup/qr.svg')).statusCode).toBe(404);
      expect((await app.inject({ method: 'POST', url: '/api/setup/start', remoteAddress: '192.168.1.9' })).statusCode).toBe(403);
      const started = await app.inject({ method: 'POST', url: '/api/setup/start', remoteAddress: '127.0.0.1' });
      expect(started.json()).toMatchObject({ active: true, reason: 'requested' });
      const qr = await app.inject('/api/setup/qr.svg');
      expect(qr.headers['content-type']).toContain('image/svg+xml');
      // Never hand the one-time code to another device, even if HOST exposes the server.
      expect((await app.inject({ url: '/api/setup', remoteAddress: '192.168.1.9' })).json()).toMatchObject({ active: true, url: null });
      expect((await app.inject({ url: '/api/setup/qr.svg', remoteAddress: '192.168.1.9' })).statusCode).toBe(403);
      expect((await app.inject('/api/setup')).json().url).toMatch(/\/setup\?t=/);
      // First run: health answers (the watchdog needs it), data endpoints explain what to do.
      expect((await app.inject('/api/health')).json()).toMatchObject({ ok: false, setup: true, display: null });
      expect((await app.inject('/api/events')).statusCode).toBe(503);
    } finally {
      await setup.stop();
      await app.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('Back on the remote closes a session opened to change settings, never first-run setup', async () => {
    const { buildSetupOnlyApp } = await import('../server/src/setup/routes.js');
    const dir = await mkdtemp(path.join(tmpdir(), 'ourglass-stop-'));
    const setup = new SetupManager({ envFile: path.join(dir, '.env'), port: 0, onSaved: () => {} });
    const app = await buildSetupOnlyApp({ staticDir: '/nonexistent', setup });
    const stop = (remoteAddress = '127.0.0.1') => app.inject({ method: 'POST', url: '/api/setup/stop', remoteAddress });
    try {
      // Nothing open: a harmless no-op.
      expect((await stop()).json()).toMatchObject({ active: false });

      await setup.start('requested');
      expect((await stop('192.168.1.9')).statusCode).toBe(403);
      expect(setup.status().active).toBe(true);
      expect((await stop()).json()).toEqual({ active: false, reason: null, url: null });
      expect((await app.inject('/api/setup/qr.svg')).statusCode).toBe(404);

      await setup.start('first-run');
      expect((await stop()).json()).toMatchObject({ active: true, reason: 'first-run' });
    } finally {
      await setup.stop();
      await app.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('setup robustness', () => {
  it('a double-tap saves once; the second request is refused', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'ourglass-race-'));
    const envFile = path.join(dir, '.env');
    await writeFile(envFile, ENV);
    let saved = 0;
    const setup = new SetupManager({ envFile, port: 0, onSaved: () => saved++ });
    try {
      const { url } = await setup.start('first-run', '127.0.0.1');
      const local = url!.replace(/^http:\/\/[^:/]+/, 'http://127.0.0.1');
      const body = JSON.stringify({ changes: { LATITUDE: '40.68', LONGITUDE: '-73.94' } });
      const send = () => fetch(local, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
      const statuses = (await Promise.all([send(), send()])).map((r) => r.status).sort();
      expect(statuses).toEqual([200, 404]);
      await new Promise((r) => setTimeout(r, 400));
      expect(saved).toBe(1);
    } finally {
      await setup.stop();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('explains a taken setup port instead of failing vaguely', async () => {
    const { buildSetupOnlyApp } = await import('../server/src/setup/routes.js');
    const net = await import('node:net');
    const blocker = net.createServer().listen(0, '0.0.0.0');
    await new Promise((r) => blocker.once('listening', r));
    const port = (blocker.address() as { port: number }).port;
    const setup = new SetupManager({ envFile: '/nonexistent/.env', port, onSaved: () => {} });
    const app = await buildSetupOnlyApp({ staticDir: '/nonexistent', setup });
    try {
      const res = await app.inject({ method: 'POST', url: '/api/setup/start', remoteAddress: '127.0.0.1' });
      expect(res.statusCode).toBe(500);
      expect(res.json().error).toMatch(/could not open the setup page: .*EADDRINUSE/);
      expect(setup.status().active).toBe(false);
    } finally {
      await app.close();
      blocker.close();
    }
  });
});
