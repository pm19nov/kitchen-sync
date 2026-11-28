export async function getJson<T>(path: string, timeoutMs = 8000): Promise<T> {
  const res = await fetch(path, { signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' });
  if (!res.ok) throw new Error(`${path} responded ${res.status}`);
  return (await res.json()) as T;
}
