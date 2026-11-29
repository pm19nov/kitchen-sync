/**
 * Reads and updates a .env file without disturbing it: comments, blank lines and the order of settings are kept;
 * changed settings are updated in place, new ones appended, cleared ones emptied. Values are always written in
 * double quotes, so a `#` in a link can never be read as a comment.
 */
import { chmod, readFile, rename, writeFile } from 'node:fs/promises';
import { parseEnv as utilParseEnv } from 'node:util';

const LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/;

/** Parses .env text exactly the way Node's own loader (process.loadEnvFile) will read it back. */
export function parseEnv(text: string): Record<string, string> {
  return { ...utilParseEnv(text) } as Record<string, string>;
}

/**
 * A value as written to .env: double-quoted, so `#` and spaces are safe. Quotes, backslashes and line breaks are
 * refused rather than escaped: no setting needs them, and they are how a value could break out of its line.
 */
export function quote(value: string): string {
  if (/["\\\r\n]/.test(value)) throw new Error('values cannot contain quotes, backslashes or line breaks');
  return `"${value}"`;
}

/**
 * Applies changes to .env text. `null` clears a setting (keeps the line, empty value).
 * Keys must be plain env names; anything else is refused.
 */
export function updateEnvText(text: string, changes: Record<string, string | null>): string {
  for (const key of Object.keys(changes)) {
    if (!/^[A-Z][A-Z0-9_]*$/.test(key)) throw new Error(`refusing to write setting "${key}"`);
  }
  const pending = new Map(Object.entries(changes));
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  const out = lines.map((line) => {
    const m = LINE.exec(line);
    if (!m || !pending.has(m[1]!)) return line;
    const value = pending.get(m[1]!);
    pending.delete(m[1]!);
    return `${m[1]}=${value === null || value === undefined ? '' : quote(value)}`;
  });
  const added = [...pending].filter(([, v]) => v !== null && v !== '');
  if (added.length > 0) {
    out.push('', '# Added by Ourglass setup');
    for (const [k, v] of added) out.push(`${k}=${quote(v!)}`);
  }
  return `${out.join('\n')}\n`;
}

export async function readEnvFile(file: string): Promise<string> {
  try {
    return await readFile(file, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return '';
    throw err;
  }
}

/** Atomic write (temp file + rename), readable by the owner only. */
export async function writeEnvFile(file: string, text: string): Promise<void> {
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, text, { mode: 0o600 });
  await chmod(tmp, 0o600);
  await rename(tmp, file);
}
