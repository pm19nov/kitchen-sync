import { describe, expect, it } from 'vitest';
import { albumToken, ICloudAlbumClient, isAppleContentHost, partitionHost, pickDerivative } from '../server/src/photos/icloud.js';

// Synthetic tokens only: a real album token is a secret.
const LINK = 'https://www.icloud.com/sharedalbum/#B0aGWZuqDGKQLPx';

describe('album link parsing', () => {
  it('extracts the token after the hash, ignoring extra ;segments', () => {
    expect(albumToken(LINK)).toBe('B0aGWZuqDGKQLPx');
    expect(albumToken(`${LINK};CAEB`)).toBe('B0aGWZuqDGKQLPx');
  });

  it('rejects links without a plausible token', () => {
    expect(() => albumToken('https://www.icloud.com/sharedalbum/')).toThrow();
    expect(() => albumToken('https://www.icloud.com/sharedalbum/#../../etc')).toThrow();
  });

  it('derives the partition host from the token', () => {
    expect(partitionHost('B0aGWZuqDGKQLPx')).toBe('p36-sharedstreams.icloud.com'); // 0*62 + 'a'(36)
    expect(partitionHost('A1xxxxxxxxxx')).toBe('p01-sharedstreams.icloud.com');
    expect(partitionHost('B1Hxxxxxxxxx')).toBe('p79-sharedstreams.icloud.com'); // 1*62 + 'H'(17)
  });
});

describe('pickDerivative', () => {
  it('picks a size that is sharp full-screen, not the thumbnail', () => {
    const d = { '342': { checksum: 'small', width: 257, height: 342 }, '2049': { checksum: 'big', width: 1537, height: 2049 } };
    expect(pickDerivative(d)?.checksum).toBe('big');
  });

  it('takes the full photo even when it is a little over 2000px (the 508px-thumbnail bug)', () => {
    const d = { '508': { checksum: 'thumb', width: 508, height: 339 }, '2171': { checksum: 'full', width: 2171, height: 1448 } };
    expect(pickDerivative(d)?.checksum).toBe('full');
  });

  it('prefers the smallest size that is still big enough', () => {
    const d = {
      a: { checksum: 'exact', width: 1440, height: 1920 },
      b: { checksum: 'original', width: 3024, height: 4032 },
      c: { checksum: 'thumb', width: 257, height: 342 },
    };
    expect(pickDerivative(d)?.checksum).toBe('exact');
  });

  it('takes the largest available when nothing is full-screen size', () => {
    const d = { a: { checksum: 'small', width: 257, height: 342 }, b: { checksum: 'medium', width: 900, height: 1200 } };
    expect(pickDerivative(d)?.checksum).toBe('medium');
  });

  it('avoids enormous originals when a reasonable size exists', () => {
    const d = { a: { checksum: 'huge', width: 8064, height: 6048 }, b: { checksum: 'large', width: 4000, height: 3000 } };
    expect(pickDerivative(d)?.checksum).toBe('large');
  });

  it('returns null when there is nothing usable', () => {
    expect(pickDerivative({})).toBeNull();
  });
});

describe('isAppleContentHost', () => {
  it('only allows Apple hosts', () => {
    expect(isAppleContentHost('cvws.icloud-content.com')).toBe(true);
    expect(isAppleContentHost('p36-sharedstreams.icloud.com')).toBe(true);
    expect(isAppleContentHost('icloud-content.com.evil.example')).toBe(false);
    expect(isAppleContentHost('evilicloud.com')).toBe(false);
  });
});

type Call = { url: string; body: unknown };

function fakeFetch(handler: (url: string, body: any) => Response) {
  const calls: Call[] = [];
  const impl = (async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, body });
    return handler(url, body);
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const stream = {
  streamName: 'Kitchen',
  photos: [
    {
      photoGuid: 'G1',
      dateCreated: '2026-11-20T21:43:19Z',
      caption: ' Beach day ',
      derivatives: { '342': { checksum: 'c1s', width: '257', height: '342' }, '2049': { checksum: 'c1', width: '1537', height: '2049' } },
    },
    { photoGuid: 'V1', mediaAssetType: 'video', derivatives: { '720': { checksum: 'v', width: '1280', height: '720' } } },
    { photoGuid: 'G2', derivatives: { '2049': { checksum: 'c2', width: '2049', height: '1537' } } },
  ],
};

describe('ICloudAlbumClient', () => {
  it('reads photos, skipping videos, with normalised metadata', async () => {
    const { impl, calls } = fakeFetch(() => Response.json(stream));
    const album = await new ICloudAlbumClient(LINK, impl).getAlbum();
    expect(calls[0]).toEqual({
      url: 'https://p36-sharedstreams.icloud.com/B0aGWZuqDGKQLPx/sharedstreams/webstream',
      body: { streamCtag: null },
    });
    expect(album).toEqual({
      name: 'Kitchen',
      photos: [
        { guid: 'G1', checksum: 'c1', width: 1537, height: 2049, takenAt: '2026-11-20T21:43:19.000Z', caption: 'Beach day' },
        { guid: 'G2', checksum: 'c2', width: 2049, height: 1537, takenAt: null, caption: null },
      ],
    });
  });

  it('follows the 330 partition redirect once', async () => {
    const { impl, calls } = fakeFetch((url) =>
      url.includes('p36-') ? Response.json({ 'X-Apple-MMe-Host': 'p99-sharedstreams.icloud.com' }, { status: 330 }) : Response.json(stream),
    );
    const client = new ICloudAlbumClient(LINK, impl);
    await client.getAlbum();
    await client.getAlbum();
    expect(calls.map((c) => new URL(c.url).host)).toEqual([
      'p36-sharedstreams.icloud.com',
      'p99-sharedstreams.icloud.com',
      'p99-sharedstreams.icloud.com',
    ]);
  });

  it('refuses a redirect to a non-Apple host', async () => {
    const { impl } = fakeFetch(() => Response.json({ 'X-Apple-MMe-Host': 'evil.example' }, { status: 330 }));
    await expect(new ICloudAlbumClient(LINK, impl).getAlbum()).rejects.toThrow(/unexpected host/);
  });

  it('explains a 404 (album deleted or Public Website turned off)', async () => {
    const { impl } = fakeFetch(() => new Response('', { status: 404 }));
    await expect(new ICloudAlbumClient(LINK, impl).getAlbum()).rejects.toThrow(/Public Website/);
  });

  it('rejects an unexpected response shape', async () => {
    const { impl } = fakeFetch(() => Response.json({ hello: 'world' }));
    await expect(new ICloudAlbumClient(LINK, impl).getAlbum()).rejects.toThrow();
  });

  it('builds download URLs in batches and drops non-Apple hosts', async () => {
    const guids = Array.from({ length: 30 }, (_, i) => `G${i}`);
    const { impl, calls } = fakeFetch((_url, body) =>
      Response.json({
        items: Object.fromEntries(
          (body.photoGuids as string[]).map((g) => [
            `ck-${g}`,
            { url_location: g === 'G3' ? 'evil.example' : 'loc', url_path: `/path/${g}` },
          ]),
        ),
        locations: { loc: { scheme: 'https', hosts: ['cvws.icloud-content.com'] } },
      }),
    );
    const urls = await new ICloudAlbumClient(LINK, impl).getAssetUrls(guids);
    expect(calls.map((c) => (c.body as { photoGuids: string[] }).photoGuids.length)).toEqual([25, 5]);
    expect(urls.get('ck-G0')).toBe('https://cvws.icloud-content.com/path/G0');
    expect(urls.has('ck-G3')).toBe(false);
    expect(urls.size).toBe(29);
  });
});
