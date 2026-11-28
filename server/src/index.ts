import path from 'node:path';
import type { CalendarEvent, Weather } from '../../shared/types.js';
import { buildApp, type Sources } from './app.js';
import { CachedSource } from './cache.js';
import { CalDavClient } from './calendar/caldav.js';
import { fetchFeedEvents } from './calendar/feeds.js';
import { calendarEventsSchema, fetchHouseholdEvents } from './calendar/household.js';
import { sampleEvents } from '../../shared/sample.js';
import { type Config, loadConfig } from './config.js';
import { loadEnv } from './env.js';
import { CombinedAlbumClient, FolderAlbumClient } from './photos/folder.js';
import { type AlbumClient, ICloudAlbumClient } from './photos/icloud.js';
import { downloadImage, type StoredPhoto, storedPhotosSchema, syncAlbum } from './photos/library.js';
import { processPhoto } from './photos/process.js';
import { SystemMonitor } from './system.js';
import { fetchWeather, weatherSchema } from './weather.js';

loadEnv();

let config: Config;
try {
  config = loadConfig();
} catch (err) {
  // A configuration mistake won't fix itself: say what's wrong and stop (exit 78 = EX_CONFIG; the systemd unit
  // doesn't restart on it, so the journal shows this message instead of a restart loop).
  console.error(err instanceof Error ? err.message : err);
  process.exit(78);
}

// Anything unexpected: log it and exit, so systemd starts a clean process within seconds
// (rather than limping on in an unknown state).
for (const event of ['uncaughtException', 'unhandledRejection'] as const) {
  process.on(event, (err) => {
    console.error(`fatal: ${event}`, err);
    process.exit(1);
  });
}
const MINUTE = 60_000;

function calendarSources(): CachedSource<CalendarEvent[]>[] {
  const { accounts, serverUrl, hidden, family, meals, feeds } = config.calendar;
  const log = (msg: string, err: unknown) => app.log.warn({ err }, msg);
  const feedSources = feeds.map(
    (feed) =>
      new CachedSource<CalendarEvent[]>({
        name: `calendar link: ${feed.name}`,
        file: path.join(config.dataDir, 'cache', `feed-${feed.key}.json`),
        ttlMs: 15 * MINUTE,
        retryAfterMs: 5 * MINUTE,
        fetch: () => fetchFeedEvents(feed, new Date(), config.timezone, fetch, log),
        parse: (raw) => calendarEventsSchema.parse(raw),
        onError: log,
      }),
  );
  if (accounts.length === 0) {
    // Sample events only while nothing real is configured.
    if (feedSources.length > 0) return feedSources;
    return [
      new CachedSource<CalendarEvent[]>({
        name: 'calendar (sample)',
        file: null,
        ttlMs: 5 * MINUTE,
        retryAfterMs: MINUTE,
        fetch: async () => sampleEvents(new Date(), config.timezone),
        parse: (raw) => calendarEventsSchema.parse(raw),
        onError: log,
      }),
    ];
  }
  const clients = accounts.map((a) => ({ person: a.person, client: new CalDavClient(a.username, a.password, serverUrl) }));
  return [
    new CachedSource<CalendarEvent[]>({
      name: 'calendar: iCloud',
      file: path.join(config.dataDir, 'cache', 'calendar.json'),
      ttlMs: 5 * MINUTE,
      retryAfterMs: 2 * MINUTE,
      fetch: () => fetchHouseholdEvents(clients, { hidden, family, meals }, new Date(), config.timezone, log),
      parse: (raw) => calendarEventsSchema.parse(raw),
      onError: log,
    }),
    ...feedSources,
  ];
}

function photoSource(): CachedSource<StoredPhoto[]> {
  const { albumUrl, folder: folderPath } = config.photos;
  const folder = folderPath ? new FolderAlbumClient(folderPath) : null;
  const clients: AlbumClient[] = [...(albumUrl ? [new ICloudAlbumClient(albumUrl)] : []), ...(folder ? [folder] : [])];
  const client = clients.length === 0 ? null : clients.length === 1 ? clients[0]! : new CombinedAlbumClient(clients);
  const source: CachedSource<StoredPhoto[]> = new CachedSource<StoredPhoto[]>({
    name: client ? 'photos' : 'photos (none configured)',
    // Bump the version when stored photos change shape (v2: blurred copies), forcing a resync on upgrade.
    file: path.join(config.photos.dir, 'manifest.v2.json'),
    // One small request to iCloud; only new photos are downloaded. Removals show up within 10 minutes.
    ttlMs: 10 * MINUTE,
    retryAfterMs: 5 * MINUTE,
    // The first sync downloads and processes every photo (about a second each on a Pi).
    timeoutMs: 30 * MINUTE,
    fetch: async () => {
      if (!client) return [];
      // A sync abandoned by the cache's timeout may still be running: never let two write the same files.
      if (syncing) throw new Error('previous photo sync is still running');
      syncing = true;
      try {
        return await sync(client);
      } finally {
        syncing = false;
      }
    },
    parse: (raw) => storedPhotosSchema.parse(raw),
    onError: (msg, err) => app.log.warn({ err }, msg),
  });
  let syncing = false;
  const sync = async (client: AlbumClient) => {
    const photos = await syncAlbum({
      client,
      dir: config.photos.dir,
      previous: source.current() ?? [],
      download: (url) => (url.startsWith('file:') && folder ? folder.read(url) : downloadImage(url)),
      process: processPhoto,
      log: (msg, err) => app.log.warn({ err }, msg),
    });
    app.log.info(`photos: ${photos.length} in album`);
    return photos;
  };
  return source;
}

const sources: Sources = {
  weather: new CachedSource<Weather>({
    name: 'weather',
    // One file per unit, so switching TEMPERATURE_UNIT never shows the old unit's numbers.
    file: path.join(config.dataDir, 'cache', `weather-${config.display.temperatureUnit}.json`),
    ttlMs: 15 * MINUTE,
    retryAfterMs: 2 * MINUTE,
    fetch: () => fetchWeather({ ...config, temperatureUnit: config.display.temperatureUnit }),
    parse: (raw) => weatherSchema.parse(raw),
    onError: (msg, err) => app.log.warn({ err }, msg),
  }),
  events: calendarSources(),
  photos: photoSource(),
};

const system = new SystemMonitor().start();

const app = await buildApp({ config, logger: { level: config.logLevel }, sources, system });

// Graceful shutdown so systemd restarts are clean.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.log.info(`${signal} received, shutting down`);
    system.stop();
    // Never hang on shutdown: systemd would wait 90 s before killing us.
    setTimeout(() => process.exit(1), 5_000).unref();
    app.close().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  });
}

await app.listen({ port: config.port, host: config.host });

// Keep caches warm so the display (and the health page) never wait on a cold fetch.
// get() only refetches when data is past its TTL; failures are already logged and cached.
const warm = () => {
  for (const source of [sources.weather, ...sources.events, sources.photos]) source.get().catch(() => {});
};
warm();
setInterval(warm, MINUTE).unref();
