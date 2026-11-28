import { mkdir, mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CombinedAlbumClient, FolderAlbumClient, folderPhotoId } from '../server/src/photos/folder.js';
import type { AlbumClient } from '../server/src/photos/icloud.js';
import { syncAlbum } from '../server/src/photos/library.js';

let root: string;
let folder: string;
let store: string;
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'kitchen-sync-folder-'));
  folder = path.join(root, 'pictures');
  store = path.join(root, 'store');
  await mkdir(path.join(folder, 'trip'), { recursive: true });
});
afterEach(() => rm(root, { recursive: true, force: true }));

async function put(rel: string, content: string, mtime: number): Promise<void> {
  const file = path.join(folder, rel);
  await writeFile(file, content);
  await utimes(file, mtime, mtime);
}

const fakeProcess = async (input: Buffer) => ({
  data: input,
  blurred: Buffer.from('blur'),
  width: 1920,
  height: 1080,
  focusX: 0.5,
  focusY: 0.5,
});

describe('FolderAlbumClient', () => {
  it('lists pictures newest first, including subfolders, skipping hidden and non-image files', async () => {
    await put('old.jpg', 'a', 1_000);
    await put('trip/new.PNG', 'b', 3_000);
    await put('mid.webp', 'c', 2_000);
    await put('.hidden.jpg', 'd', 4_000);
    await put('notes.txt', 'e', 5_000);
    await put('empty.jpg', '', 6_000);
    const album = await new FolderAlbumClient(folder).getAlbum();
    expect(album.photos.map((p) => p.guid)).toEqual([
      folderPhotoId(path.join('trip', 'new.PNG')),
      folderPhotoId('mid.webp'),
      folderPhotoId('old.jpg'),
    ]);
    expect(album.photos.every((p) => /^f-[0-9a-f]{24}$/.test(p.guid))).toBe(true);
  });

  it('syncs: processes new files, re-processes changed ones, removes deleted ones', async () => {
    const client = new FolderAlbumClient(folder);
    const deps = { client, dir: store, download: (url: string) => client.read(url), process: fakeProcess };
    await put('a.jpg', 'first', 1_000);
    await put('b.jpg', 'bee', 1_000);
    let photos = await syncAlbum({ ...deps, previous: [] });
    expect(photos).toHaveLength(2);

    let processed = 0;
    await put('a.jpg', 'second version', 2_000);
    await rm(path.join(folder, 'b.jpg'));
    photos = await syncAlbum({ ...deps, previous: photos, process: async (b) => (processed++, fakeProcess(b)) });
    expect(processed).toBe(1);
    expect(photos.map((p) => p.id)).toEqual([folderPhotoId('a.jpg')]);
    expect((await readdir(store)).sort()).toEqual([`${folderPhotoId('a.jpg')}.blur.jpg`, `${folderPhotoId('a.jpg')}.jpg`]);
  });

  it('never reads outside the folder', async () => {
    const client = new FolderAlbumClient(folder);
    await expect(client.read(pathToFileURL(path.join(root, 'secret.jpg')).href)).rejects.toThrow('outside');
  });

  it('explains an unreadable folder', async () => {
    await expect(new FolderAlbumClient(path.join(root, 'nope')).getAlbum()).rejects.toThrow('cannot read PHOTOS_FOLDER');
  });
});

describe('CombinedAlbumClient', () => {
  const fake = (prefix: string, asked: string[][]): AlbumClient => ({
    getAlbum: async () => ({
      name: prefix,
      photos: [{ guid: `${prefix}1`, checksum: `${prefix}c`, width: 1, height: 1, takenAt: null, caption: null }],
    }),
    getAssetUrls: async (guids) => {
      asked.push([...guids]);
      return new Map(guids.map((g) => [`${g}c`.replace('1c', 'c'), `https://x/${g}`]));
    },
  });

  it('merges albums and asks each source only about its own photos', async () => {
    const a: string[][] = [];
    const b: string[][] = [];
    const c = new CombinedAlbumClient([fake('A', a), fake('B', b)]);
    const album = await c.getAlbum();
    expect(album.photos.map((p) => p.guid)).toEqual(['A1', 'B1']);
    const urls = await c.getAssetUrls(['B1']);
    expect(a).toEqual([]);
    expect(b).toEqual([['B1']]);
    expect([...urls.keys()]).toEqual(['Bc']);
  });

  it('fails as a whole when one source fails, so nothing on disk is deleted', async () => {
    const broken: AlbumClient = { getAlbum: async () => Promise.reject(new Error('iCloud down')), getAssetUrls: async () => new Map() };
    await expect(new CombinedAlbumClient([fake('A', []), broken]).getAlbum()).rejects.toThrow('iCloud down');
  });
});
