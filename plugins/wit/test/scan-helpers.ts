import type { Fetch } from "../src/collect/scan/net.ts";

/** A fake network: answers by URL prefix, records every request and its options. */
export function fakeNet(routes: Record<string, unknown | ((url: string) => unknown)>) {
  const asked: { url: string; init: Parameters<Fetch>[1] }[] = [];
  const fetch: Fetch = async (url, init) => {
    asked.push({ url, init });
    const hit = Object.keys(routes).find((k) => url.startsWith(k));
    const body = hit === undefined ? undefined : typeof routes[hit] === "function" ? (routes[hit] as (u: string) => unknown)(url) : routes[hit];
    const status = body === undefined ? 404 : typeof body === "number" ? body : 200;
    return { ok: status === 200, status, json: async () => body };
  };
  return { fetch, asked };
}
