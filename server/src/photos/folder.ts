/**
 * Photos from a local folder (PHOTOS_FOLDER): for anyone not using iCloud, or as a fallback. Fill it any way
 * you like: a USB stick, a network share, Syncthing, Dropbox, rsync from a laptop.
 *
 * It plugs into the same sync as the iCloud album (library.ts): new or changed files are processed, removed
 * files disappear from the display. Files are identified by their path; a changed size or modification time
 * re-processes them.
 */
import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Album, AlbumClient, AlbumPhoto } from './icloud.js';
import { MAX_DOWNLOAD_BYTES } from './library.js';

/** Formats sharp can read out of the box. (iPhone HEIC needs converting first: export as JPEG.) */
const IMAGE = /\.(jpe?g|png|webp|avif|tiff?|gif)$/i;
const MAX_FILES = 5000;
const MAX_DEPTH = 4;

/** Folder photo ids start with "f-", which never collides with an iCloud GUID (upper-case hex). */
export const FOLDER_ID_PREFIX = 'f-';

export const folderPhotoId = (relativePath: string) =>
  FOLDER_ID_PREFIX + createHash('sha256').update(relativePath).digest('hex').slice(0, 24);

interface Found {
  file: string;
  relative: string;
  size: number;
  mtimeMs: number;
}

export class FolderAlbumClient implements AlbumClient {
  private files = new Map<string, Found>();

  constructor(private readonly root: string) {}

  async getAlbum(): Promise<Album> {
    const found: Found[] = [];
    await this.walk(this.root, 0, found);
    // Newest first, like the iCloud album.
    found.sort((a, b) => b.mtimeMs - a.mtimeMs || a.relative.localeCompare(b.relative));
    this.files = new Map();
    const photos: AlbumPhoto[] = found.map((f) => {
      const guid = folderPhotoId(f.relative);
      this.files.set(guid, f);
      return {
        guid,
        // Changes whenever the file does, so an edited photo is processed again.
        checksum: `${guid}:${f.size}:${Math.round(f.mtimeMs)}`,
        width: 0,
        height: 0,
        takenAt: null,
        caption: null,
      };
    });
    return { name: path.basename(this.root), photos };
  }

  async getAssetUrls(guids: readonly string[]): Promise<Map<string, string>> {
    const urls = new Map<string, string>();
    for (const guid of guids) {
      const f = this.files.get(guid);
      if (f) urls.set(`${guid}:${f.size}:${Math.round(f.mtimeMs)}`, pathToFileURL(f.file).href);
    }
    return urls;
  }

  /** Reads a file this client listed (never anything outside the folder). */
  async read(url: string): Promise<Buffer> {
    const file = fileURLToPath(url);
    const rel = path.relative(this.root, file);
    if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('refusing to read outside the photo folder');
    const { size } = await stat(file);
    if (size > MAX_DOWNLOAD_BYTES) throw new Error(`photo too large (${size} bytes)`);
    return readFile(file);
  }

  private async walk(dir: string, depth: number, out: Found[]): Promise<void> {
    if (depth > MAX_DEPTH || out.length >= MAX_FILES) return;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (err) {
      if (depth === 0) throw new Error(`cannot read PHOTOS_FOLDER (${(err as NodeJS.ErrnoException).code ?? 'error'})`);
      return;
    }
    for (const e of entries) {
      if (out.length >= MAX_FILES) return;
      if (e.name.startsWith('.')) continue; // hidden files, .DS_Store, Syncthing's .stfolder
      const file = path.join(dir, e.name);
      if (e.isDirectory()) {
        await this.walk(file, depth + 1, out);
      } else if (e.isFile() && IMAGE.test(e.name)) {
        try {
          const s = await stat(file);
          if (s.size > 0) out.push({ file, relative: path.relative(this.root, file), size: s.size, mtimeMs: s.mtimeMs });
        } catch {
          // Removed while scanning: it simply isn't there this time.
        }
      }
    }
  }
}

/** Several photo sources shown as one album (e.g. the iCloud album plus a local folder). */
export class CombinedAlbumClient implements AlbumClient {
  private owner = new Map<string, AlbumClient>();

  constructor(private readonly clients: readonly AlbumClient[]) {}

  /**
   * All or nothing: if one source fails, the whole sync fails and the photos already on disk stay as they are
   * (a partial album would make the sync delete the failed source's photos).
   */
  async getAlbum(): Promise<Album> {
    const albums = await Promise.all(this.clients.map((c) => c.getAlbum()));
    this.owner = new Map();
    albums.forEach((a, i) => a.photos.forEach((p) => this.owner.set(p.guid, this.clients[i]!)));
    return {
      name:
        albums
          .map((a) => a.name)
          .filter(Boolean)
          .join(' + ') || null,
      photos: albums.flatMap((a) => a.photos),
    };
  }

  /** Each source is only asked about its own photos. */
  async getAssetUrls(guids: readonly string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    for (const c of this.clients) {
      const mine = guids.filter((g) => this.owner.get(g) === c);
      if (mine.length === 0) continue;
      for (const [k, v] of await c.getAssetUrls(mine)) out.set(k, v);
    }
    return out;
  }
}
