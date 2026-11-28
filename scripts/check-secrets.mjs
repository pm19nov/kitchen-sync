#!/usr/bin/env node
/**
 * Refuses to let secrets into git. Runs as the pre-commit hook (.githooks/pre-commit) and in CI.
 *
 *   node scripts/check-secrets.mjs            scan every tracked and to-be-tracked file
 *   node scripts/check-secrets.mjs --staged   scan only what is staged for the next commit (the hook)
 *
 * Blocks: .env and data/ files, Apple app-specific passwords, iCloud shared-album tokens, private Google
 * Calendar addresses, private keys, and any secret-looking value from your own .env appearing in a file.
 * Never prints a secret: findings name the file, line and kind only.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const staged = process.argv.includes('--staged');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

const files = (
  staged
    ? git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z')
    : git('ls-files', '-z', '--cached', '--others', '--exclude-standard')
)
  .split('\0')
  .filter(Boolean);

/** Values the tests and docs use on purpose. */
const ALLOWED = new Set(['abcd-efgh-ijkl-mnop', 'xxxx-xxxx-xxxx-xxxx', 'B0aGWZuqDGKQLPx']);

const PATTERNS = [
  { kind: 'Apple app-specific password', re: /\b[a-z]{4}-[a-z]{4}-[a-z]{4}-[a-z]{4}\b/g },
  { kind: 'iCloud shared album token', re: /sharedalbum\/#([0-9A-Za-z_-]{10,})/g, group: 1 },
  { kind: 'private Google Calendar address', re: /calendar\/ical\/[^/\s"']+\/private-[0-9a-f]{16,}/g },
  { kind: 'private key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
];

const FORBIDDEN_PATHS = [
  { kind: '.env file (secrets)', re: /(^|\/)\.env(\..+)?$/, except: /(^|\/)\.env\.example$/ },
  { kind: 'runtime data (calendar cache, photos)', re: /^data\// },
  { kind: 'private notes', re: /^private\// },
];

/** Secret-looking values from the local .env: if one shows up in a file, it was pasted there by mistake. */
function localSecrets() {
  if (!existsSync('.env')) return [];
  const out = [];
  for (const line of readFileSync('.env', 'utf8').split('\n')) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    const [, key, raw] = m;
    if (!/PASSWORD|_USER$|ALBUM_URL|CALENDAR_FEED_|TOKEN|SECRET|KEY/.test(key)) continue;
    const value = raw
      .trim()
      .replace(/^(["'])(.*)\1$/, '$2')
      .replace(/^[a-z]+\|/i, '');
    if (value.length >= 8 && !value.startsWith('preset:')) out.push({ key, value });
  }
  return out;
}

const secrets = localSecrets();
const findings = [];

for (const file of files) {
  for (const f of FORBIDDEN_PATHS) {
    if (f.re.test(file) && !(f.except && f.except.test(file))) findings.push(`${file}: ${f.kind} must never be committed`);
  }
  let text;
  try {
    text = staged ? git('show', `:${file}`) : readFileSync(file, 'utf8');
  } catch {
    continue; // deleted, or not readable as text
  }
  if (text.includes('\0')) continue; // binary
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    for (const { kind, re, group } of PATTERNS) {
      for (const m of line.matchAll(re)) {
        const value = group ? m[group] : m[0];
        if (!ALLOWED.has(value)) findings.push(`${file}:${i + 1}: looks like: ${kind}`);
      }
    }
    for (const { key, value } of secrets) {
      if (line.includes(value)) findings.push(`${file}:${i + 1}: contains the value of ${key} from your .env`);
    }
  });
}

if (findings.length > 0) {
  console.error(`✗ Secret check failed (${findings.length}):\n  ${[...new Set(findings)].join('\n  ')}`);
  console.error('\nMove secrets to .env (gitignored). If this is a false positive, add the value to ALLOWED in scripts/check-secrets.mjs.');
  process.exit(1);
}
console.log(`✓ No secrets found in ${files.length} ${staged ? 'staged ' : ''}file(s).`);
