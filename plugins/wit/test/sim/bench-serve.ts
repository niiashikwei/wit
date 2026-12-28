/**
 * The bench's server as it ships: dist/'s (bench:sim builds it first), so the filler it starts is dist's cli.js and the
 * filler's RSS is what a user's is (src/'s would add Node's TypeScript stripping, some 40 MB: PERF-8). Under the frozen
 * clock, as `wit serve` runs it (WIT_BENCH_REAL=1: kept answers and the warm-up), or keeping answers with no warm-up,
 * so a tool's first call is computed and its second kept.
 */
const SERVER = "../../dist/surfaces/server.js";
const { serveWeb } = (await import(SERVER)) as typeof import("../../src/surfaces/server.ts");

const real = process.env.WIT_BENCH_REAL === "1";
const server = await serveWeb({ root: process.env.WIT_E2E_ROOT as string, port: 0, ...(real ? { cacheMs: 10_000, warm: true } : { cacheMs: 10_000 }) });
process.stdout.write(`port ${(server.address() as { port: number }).port}\n`);
