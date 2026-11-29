import { DEMO, demoApi } from './demo.js';

export async function getJson<T>(path: string, timeoutMs = 8000): Promise<T> {
  if (DEMO) return demoApi<T>(path);
  const res = await fetch(path, { signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' });
  if (!res.ok) throw new Error(`${path} responded ${res.status}`);
  return (await res.json()) as T;
}
