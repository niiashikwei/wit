// TypeScript fixture: hand counts sit beside each row of the table in code-scan.test.ts.
export async function load<T>(this: Window, url: string, opts?: { retries: number }): Promise<T | null> {
  const r = opts?.retries ?? 1;
  for (let i = 0; i < r; i++) {
    const res = await fetch(url);
    if (res.ok) return (await res.json()) as T;
  }
  return null;
}

type Handler = (event: string) => void;
interface Api {
  call(cb: (err: Error | null) => void): void;
}

export const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);

export class Service {
  constructor(api: Api) {}
  run<K extends string>(key: K, fallback?: string): string {
    const value = key.length > 3 ? key : fallback;
    return value ?? "none";
  }
}
