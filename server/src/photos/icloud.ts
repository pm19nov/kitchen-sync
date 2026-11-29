/**
 * Client for an iCloud Shared Album published with "Public Website".
 *
 * This is the same undocumented API the icloud.com album page uses, so it may change without
 * notice. Everything is validated, failures surface as errors, and the caller keeps serving its
 * local copies, so a change on Apple's side degrades to "no new photos", never a blank screen.
 */
import { z } from 'zod';

const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/** Extracts the album token from a link like https://www.icloud.com/sharedalbum/#B0aGWZuqDGKQLPx */
export function albumToken(link: string): string {
  const afterHash = link.includes('#') ? link.slice(link.indexOf('#') + 1) : link;
  const token = (afterHash.split(';')[0] ?? '').trim();
  if (!/^[0-9A-Za-z_-]{10,}$/.test(token)) {
    throw new Error('PHOTOS_ALBUM_URL does not look like an iCloud shared album link');
  }
  return token;
}

/** The album's storage partition is encoded in the token's first characters. */
export function partitionHost(token: string): string {
  const digit = (c: string | undefined) => {
    const i = c === undefined ? -1 : BASE62.indexOf(c);
    if (i < 0) throw new Error('Invalid iCloud album token');
    return i;
  };
  const partition = token[0] === 'A' ? digit(token[1]) : digit(token[1]) * 62 + digit(token[2]);
  return `p${String(partition).padStart(2, '0')}-sharedstreams.icloud.com`;
}

const derivativeSchema = z.object({
  checksum: z.string(),
  width: z.coerce.number(),
  height: z.coerce.number(),
});

const streamSchema = z.object({
  streamName: z.string().optional(),
  photos: z.array(
    z.object({
      photoGuid: z.string(),
      dateCreated: z.string().optional(),
      caption: z.string().optional(),
      mediaAssetType: z.string().optional(),
      derivatives: z.record(z.string(), derivativeSchema),
    }),
  ),
});

const assetUrlsSchema = z.object({
  items: z.record(z.string(), z.object({ url_location: z.string(), url_path: z.string() })),
  locations: z.record(z.string(), z.object({ scheme: z.string().optional(), hosts: z.array(z.string()).optional() })).optional(),
});

export interface AlbumPhoto {
  guid: string;
  /** Identifies the chosen image size; used to look up its download URL. */
  checksum: string;
  width: number;
  height: number;
  takenAt: string | null;
  caption: string | null;
}

export interface Album {
  name: string | null;
  photos: AlbumPhoto[];
}

/** Long edge needed for a sharp full-screen photo on the 1080p TV (photos are stored at this size). */
export const NEEDED_EDGE = 1920;
/** Never download anything bigger than this (a 48 MP original would be wasteful on the Pi). */
export const MAX_EDGE = 6000;

/**
 * Which of the sizes iCloud offers to download: the smallest one that is still sharp full-screen
 * (long edge ≥ 1920), else the largest there is. Shared albums offer different sets per photo, e.g.
 * {508×339, 2171×1448} or {342, 2049}: a "largest under a cap" rule once picked the 508px thumbnail.
 */
export function pickDerivative(
  derivatives: Record<string, { checksum: string; width: number; height: number }>,
): { checksum: string; width: number; height: number } | null {
  type D = { checksum: string; width: number; height: number };
  const all = Object.values(derivatives).filter((d) => d.width > 0 && d.height > 0);
  const edge = (d: D) => Math.max(d.width, d.height);
  const area = (d: D) => d.width * d.height;
  const withinCap = all.filter((d) => edge(d) <= MAX_EDGE);
  const pool = withinCap.length > 0 ? withinCap : all;
  const sharp = pool.filter((d) => edge(d) >= NEEDED_EDGE);
  if (sharp.length > 0) return sharp.sort((a, b) => area(a) - area(b))[0]!;
  return pool.sort((a, b) => area(b) - area(a))[0] ?? null;
}

/** Only download from Apple's own content hosts. */
export function isAppleContentHost(host: string): boolean {
  return /(^|\.)icloud(-content)?\.com$/i.test(host);
}

export interface AlbumClient {
  getAlbum(): Promise<Album>;
  /** Download URLs (valid for about an hour) keyed by derivative checksum. */
  getAssetUrls(guids: readonly string[]): Promise<Map<string, string>>;
}

const URL_BATCH = 25;
/** How long to wait for iCloud's album list and download links (slow for large albums). */
export const ALBUM_REQUEST_TIMEOUT_MS = 60_000;

export class ICloudAlbumClient implements AlbumClient {
  private host: string;
  private readonly token: string;

  constructor(
    link: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.token = albumToken(link);
    this.host = partitionHost(this.token);
  }

  async getAlbum(): Promise<Album> {
    const stream = streamSchema.parse(await this.post('webstream', { streamCtag: null }));
    const photos: AlbumPhoto[] = [];
    for (const p of stream.photos) {
      if (p.mediaAssetType === 'video') continue; // photos only for now
      const d = pickDerivative(p.derivatives);
      if (!d) continue;
      const taken = p.dateCreated && !Number.isNaN(Date.parse(p.dateCreated)) ? new Date(p.dateCreated).toISOString() : null;
      photos.push({
        guid: p.photoGuid,
        checksum: d.checksum,
        width: d.width,
        height: d.height,
        takenAt: taken,
        caption: p.caption?.trim() || null,
      });
    }
    return { name: stream.streamName ?? null, photos };
  }

  async getAssetUrls(guids: readonly string[]): Promise<Map<string, string>> {
    const urls = new Map<string, string>();
    for (let i = 0; i < guids.length; i += URL_BATCH) {
      const r = assetUrlsSchema.parse(await this.post('webasseturls', { photoGuids: guids.slice(i, i + URL_BATCH) }));
      for (const [checksum, item] of Object.entries(r.items)) {
        const host = r.locations?.[item.url_location]?.hosts?.[0] ?? item.url_location;
        if (!isAppleContentHost(host)) continue;
        urls.set(checksum, `https://${host}${item.url_path}`);
      }
    }
    return urls;
  }

  private async post(endpoint: string, body: unknown): Promise<unknown> {
    // Apple answers 330 with the right partition host when our guess is wrong; follow it once.
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await this.fetchImpl(`https://${this.host}/${this.token}/sharedstreams/${endpoint}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        // Apple answers slowly for big albums: measured 20 s for a 155-photo album (15 s timed out every time).
        signal: AbortSignal.timeout(ALBUM_REQUEST_TIMEOUT_MS),
      });
      if (res.status === 330) {
        const redirect = ((await res.json()) as Record<string, unknown>)['X-Apple-MMe-Host'];
        if (typeof redirect !== 'string' || !/^[a-z0-9-]+-sharedstreams\.icloud\.com$/i.test(redirect)) {
          throw new Error('iCloud redirected to an unexpected host');
        }
        this.host = redirect;
        continue;
      }
      if (res.status === 404) throw new Error('iCloud album not found (is Public Website still on?)');
      if (!res.ok) throw new Error(`iCloud responded ${res.status} for ${endpoint}`);
      return res.json();
    }
    throw new Error('iCloud redirected more than once');
  }
}
