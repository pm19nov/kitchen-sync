import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Album, AlbumClient } from '../server/src/photos/icloud.js';
import { downloadImage, MAX_DOWNLOAD_BYTES, type StoredPhoto, syncAlbum } from '../server/src/photos/library.js';
import { processPhoto } from '../server/src/photos/process.js';
import { objectPosition } from '../shared/photoLayout.js';
import { backdropFor, fillsScreen } from '../web/src/fader.js';
import { ShuffleBag } from '../shared/shuffle.js';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'kitchen-sync-photos-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const albumPhoto = (guid: string, extra: Partial<Album['photos'][number]> = {}) => ({
  guid,
  checksum: `ck-${guid}`,
  width: 1537,
  height: 2049,
  takenAt: null,
  caption: null,
  ...extra,
});

function client(photos: Album['photos'], failUrls = false) {
  const asked: string[][] = [];
  const c: AlbumClient = {
    getAlbum: async () => ({ name: 'Test', photos }),
    getAssetUrls: async (guids) => {
      asked.push([...guids]);
      if (failUrls) throw new Error('offline');
      // Keyed by each photo's checksum, like iCloud.
      const checksum = (g: string) => photos.find((p) => p.guid === g)?.checksum ?? `ck-${g}`;
      return new Map(guids.map((g) => [checksum(g), `https://cvws.icloud-content.com/${g}`]));
    },
  };
  return { c, asked };
}

const fakeProcess = async (input: Buffer) => ({
  data: input,
  blurred: Buffer.from('blur'),
  width: 1440,
  height: 1920,
  focusX: 0.5,
  focusY: 0.3,
});
const fakeDownload = async (url: string) => Buffer.from(`image:${url}`);

describe('syncAlbum', () => {
  it('downloads new photos into the cache folder', async () => {
    const { c } = client([albumPhoto('A', { caption: 'Hi' }), albumPhoto('B')]);
    const result = await syncAlbum({ client: c, dir, previous: [], download: fakeDownload, process: fakeProcess });
    expect(result.map((p) => p.id)).toEqual(['A', 'B']);
    expect(result[0]).toMatchObject({ caption: 'Hi', width: 1440, focusY: 0.3 });
    expect((await readdir(dir)).sort()).toEqual(['A.blur.jpg', 'A.jpg', 'B.blur.jpg', 'B.jpg']);
  });

  it('skips photos already on disk and refreshes their captions', async () => {
    const first = client([albumPhoto('A')]);
    const previous = await syncAlbum({ client: first.c, dir, previous: [], download: fakeDownload, process: fakeProcess });
    const second = client([albumPhoto('A', { caption: 'Edited' })]);
    const result = await syncAlbum({ client: second.c, dir, previous, download: fakeDownload, process: fakeProcess });
    expect(second.asked).toEqual([]);
    expect(result[0]?.caption).toBe('Edited');
  });

  it('re-downloads a photo whose blurred copy is missing (e.g. cached before blurs existed)', async () => {
    const first = client([albumPhoto('A')]);
    const previous = await syncAlbum({ client: first.c, dir, previous: [], download: fakeDownload, process: fakeProcess });
    await rm(path.join(dir, 'A.blur.jpg'));
    const second = client([albumPhoto('A')]);
    await syncAlbum({ client: second.c, dir, previous, download: fakeDownload, process: fakeProcess });
    expect(second.asked).toEqual([['A']]);
  });

  it('re-downloads a photo whose file went missing', async () => {
    const first = client([albumPhoto('A')]);
    const previous = await syncAlbum({ client: first.c, dir, previous: [], download: fakeDownload, process: fakeProcess });
    await rm(path.join(dir, 'A.jpg'));
    const second = client([albumPhoto('A')]);
    await syncAlbum({ client: second.c, dir, previous, download: fakeDownload, process: fakeProcess });
    expect(second.asked).toEqual([['A']]);
  });

  it('re-downloads a photo when the album now offers a different size of it (e.g. after a size-choice fix)', async () => {
    const first = client([albumPhoto('A', { checksum: 'thumb' })]);
    const previous = await syncAlbum({ client: first.c, dir, previous: [], download: fakeDownload, process: fakeProcess });
    expect(previous[0]?.source).toBe('thumb');
    const second = client([albumPhoto('A', { checksum: 'full' })]);
    const result = await syncAlbum({ client: second.c, dir, previous, download: fakeDownload, process: fakeProcess });
    expect(second.asked).toEqual([['A']]);
    expect(result[0]?.source).toBe('full');
  });

  it('re-downloads photos stored before the source size was recorded', async () => {
    const first = client([albumPhoto('A')]);
    const stored = await syncAlbum({ client: first.c, dir, previous: [], download: fakeDownload, process: fakeProcess });
    const legacy = stored.map(({ source: _source, ...rest }) => rest);
    const second = client([albumPhoto('A')]);
    await syncAlbum({ client: second.c, dir, previous: legacy, download: fakeDownload, process: fakeProcess });
    expect(second.asked).toEqual([['A']]);
  });

  it('removes photos deleted from the album and stray temp files, but nothing else', async () => {
    await writeFile(path.join(dir, 'OLD.jpg'), 'x');
    await writeFile(path.join(dir, 'OLD.blur.jpg'), 'x');
    await writeFile(path.join(dir, 'A.jpg.tmp'), 'x');
    await writeFile(path.join(dir, 'manifest.json'), '{}');
    const { c } = client([albumPhoto('A')]);
    await syncAlbum({ client: c, dir, previous: [], download: fakeDownload, process: fakeProcess });
    expect((await readdir(dir)).sort()).toEqual(['A.blur.jpg', 'A.jpg', 'manifest.json']);
  });

  it('keeps going when one photo fails, so it can be retried next time', async () => {
    const { c } = client([albumPhoto('A'), albumPhoto('B')]);
    const logs: string[] = [];
    const result = await syncAlbum({
      client: c,
      dir,
      previous: [],
      process: fakeProcess,
      download: async (url) => {
        if (url.endsWith('/A')) throw new Error('timeout');
        return Buffer.from('ok');
      },
      log: (m) => logs.push(m),
    });
    expect(result.map((p) => p.id)).toEqual(['B']);
    expect(logs[0]).toMatch(/could not fetch A/);
  });

  it('refuses ids that are not safe as file names', async () => {
    const { c } = client([albumPhoto('../../evil'), albumPhoto('OK')]);
    const result = await syncAlbum({ client: c, dir, previous: [], download: fakeDownload, process: fakeProcess });
    expect(result.map((p) => p.id)).toEqual(['OK']);
  });

  it('fails as a whole when the album itself is unreachable, leaving files alone', async () => {
    await writeFile(path.join(dir, 'A.jpg'), 'x');
    const c: AlbumClient = {
      getAlbum: async () => {
        throw new Error('offline');
      },
      getAssetUrls: async () => new Map(),
    };
    const previous: StoredPhoto[] = [{ id: 'A', width: 1, height: 1, takenAt: null, caption: null, focusX: 0.5, focusY: 0.5 }];
    await expect(syncAlbum({ client: c, dir, previous, download: fakeDownload, process: fakeProcess })).rejects.toThrow('offline');
    expect(await readdir(dir)).toEqual(['A.jpg']);
  });
});

describe('downloadImage', () => {
  const respond = (body: BodyInit, headers: Record<string, string>, status = 200) =>
    (async () => new Response(body, { status, headers })) as unknown as typeof fetch;

  it('accepts images', async () => {
    expect((await downloadImage('u', respond('abc', { 'content-type': 'image/jpeg' }))).toString()).toBe('abc');
  });

  it('rejects non-images, errors and oversized files', async () => {
    await expect(downloadImage('u', respond('<html>', { 'content-type': 'text/html' }))).rejects.toThrow(/content type/);
    await expect(downloadImage('u', respond('', { 'content-type': 'image/jpeg' }, 403))).rejects.toThrow(/403/);
    await expect(
      downloadImage('u', respond('x', { 'content-type': 'image/jpeg', 'content-length': String(MAX_DOWNLOAD_BYTES + 1) })),
    ).rejects.toThrow(/too large/);
  });
});

describe('processPhoto', () => {
  it('shrinks to 1920px, applies EXIF rotation and strips metadata', async () => {
    // A 3000×2000 landscape image tagged "rotate 90°" (EXIF orientation 6) should come out portrait.
    const input = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#808080' } })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const out = await processPhoto(input);
    expect([out.width, out.height]).toEqual([1280, 1920]);
    const meta = await sharp(out.data).metadata();
    expect(meta.orientation).toBeUndefined();
    expect(meta.exif).toBeUndefined();
    const blur = await sharp(out.blurred).metadata();
    expect(Math.max(blur.width!, blur.height!)).toBe(480);
  });

  it('finds the interesting part of the image', async () => {
    // Plain grey with a bright red patch near the top: the focus point should sit near it.
    const patch = await sharp({ create: { width: 300, height: 300, channels: 3, background: '#e03020' } })
      .png()
      .toBuffer();
    const input = await sharp({ create: { width: 1200, height: 1600, channels: 3, background: '#777777' } })
      .composite([{ input: patch, left: 450, top: 150 }])
      .jpeg()
      .toBuffer();
    const out = await processPhoto(input);
    expect(out.focusY).toBeLessThan(0.35);
    expect(out.focusX).toBeGreaterThan(0.3);
    expect(out.focusX).toBeLessThan(0.7);
  });

  it('rejects data that is not an image', async () => {
    await expect(processPhoto(Buffer.from('not an image'))).rejects.toThrow();
  });
});

describe('objectPosition', () => {
  it('centres when the photo matches the box', () => {
    expect(objectPosition(1100, 1000, 1100, 1000, 0.1, 0.9)).toEqual({ x: 50, y: 50 });
  });

  it('keeps a high focus point in view on a portrait photo', () => {
    // 1440×1920 into 1136×1032: scaled to 1136×1515, so 483px of height must be cropped.
    const pos = objectPosition(1440, 1920, 1136, 1032, 0.5, 0.25);
    expect(pos.x).toBe(50);
    expect(pos.y).toBe(0); // focus at 25% is near the top: show the top
  });

  it('clamps so the crop never leaves the image', () => {
    expect(objectPosition(1440, 1920, 1136, 1032, 0.5, 0.99).y).toBe(100);
    expect(objectPosition(1440, 1920, 1136, 1032, 0.5, 0.5).y).toBe(50);
  });

  it('works along the x axis for panoramas', () => {
    // Scaled to 4128×1032: crop start = 0.8×4128 − 568 = 2734 of 2992 overflow.
    expect(objectPosition(4000, 1000, 1136, 1032, 0.8, 0.5).x).toBeCloseTo(91.4, 1);
  });
});

describe('ShuffleBag', () => {
  // Deterministic "random" so tests are repeatable.
  const seq = (...vals: number[]) => {
    let i = 0;
    return () => vals[i++ % vals.length]!;
  };

  it('shows every photo once before repeating', () => {
    const bag = new ShuffleBag(seq(0.3, 0.7, 0.1));
    bag.setItems(['a', 'b', 'c', 'd']);
    const round = [bag.next(), bag.next(), bag.next(), bag.next()];
    expect(new Set(round).size).toBe(4);
  });

  it('never shows the same photo twice in a row across rounds', () => {
    const bag = new ShuffleBag(seq(0.99, 0.0, 0.5));
    bag.setItems(['a', 'b', 'c']);
    let prev = bag.next();
    for (let i = 0; i < 30; i++) {
      const cur = bag.next();
      expect(cur).not.toBe(prev);
      prev = cur;
    }
  });

  it('puts newly added photos next, and drops removed ones', () => {
    const bag = new ShuffleBag(seq(0.5));
    bag.setItems(['a', 'b', 'c']);
    bag.next();
    bag.setItems(['a', 'c', 'new']);
    expect(bag.next()).toBe('new');
    const rest = [bag.next(), bag.next()];
    expect(rest).not.toContain('b');
  });

  it('returns null for an empty album and copes with one photo', () => {
    const bag = new ShuffleBag();
    expect(bag.next()).toBeNull();
    bag.setItems(['only']);
    expect([bag.next(), bag.next()]).toEqual(['only', 'only']);
  });
});

describe('glass backdrop', () => {
  const photo = (width: number, height: number, focusX = 0.5, focusY = 0.5) => ({
    id: 'p',
    url: '/photos/p.jpg',
    blurUrl: '/photos/p.blur.jpg',
    width,
    height,
    takenAt: null,
    caption: null,
    focusX,
    focusY,
  });

  it('fills the screen only with near-widescreen photos', () => {
    expect(fillsScreen({ width: 1920, height: 1080 })).toBe(true);
    expect(fillsScreen({ width: 1920, height: 1440 })).toBe(false); // 4:3
    expect(fillsScreen({ width: 1440, height: 1920 })).toBe(false); // portrait
  });

  it('places the blurred copy of a portrait photo centred, covering the screen', () => {
    // 3:4 scaled to cover 1920 wide → 1920×2560, centred vertically.
    expect(backdropFor(photo(1440, 1920))).toEqual({ url: '/photos/p.blur.jpg', width: 1920, height: 2560, left: 0, top: -740 });
  });

  it('anchors a filled photo on its focus point, like the photo itself', () => {
    // 2:1 panorama → 2160×1080; focus at the far right → shifted fully left.
    expect(backdropFor(photo(2000, 1000, 1, 0.5))).toEqual({ url: '/photos/p.blur.jpg', width: 2160, height: 1080, left: -240, top: 0 });
  });
});

describe('hardening', () => {
  it('refuses images too large to process safely (decompression bombs)', async () => {
    const huge = await sharp({ create: { width: 8000, height: 8000, channels: 3, background: '#000' } })
      .png({ compressionLevel: 9 })
      .toBuffer();
    await expect(processPhoto(huge)).rejects.toThrow(/pixel limit/i);
  });

  it('rejects a stored manifest whose photo ids are not path- and CSS-safe', async () => {
    const { storedPhotosSchema } = await import('../server/src/photos/library.js');
    const bad = [{ id: 'x") ; background:url(evil', width: 1, height: 1, takenAt: null, caption: null, focusX: 0.5, focusY: 0.5 }];
    expect(() => storedPhotosSchema.parse(bad)).toThrow();
  });
});
