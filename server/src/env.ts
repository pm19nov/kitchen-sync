import { statSync } from 'node:fs';

/**
 * Loads `.env` from the working directory into process.env (real environment variables win), and warns
 * if other users on the machine can read it: it holds app-specific passwords and the private album link.
 */
export function loadEnv(file = '.env', warn: (msg: string) => void = (m) => console.warn(m)): void {
  try {
    process.loadEnvFile(file);
  } catch {
    return; // No .env file: rely on the real environment (e.g. systemd's EnvironmentFile).
  }
  try {
    if (process.platform !== 'win32' && (statSync(file).mode & 0o077) !== 0) {
      warn(`warning: ${file} is readable by other users; run: chmod 600 ${file}`);
    }
  } catch {
    // Not worth failing over.
  }
}
