/** The bench's server, under the frozen clock: as `wit serve` runs it (WIT_BENCH_REAL=1: kept answers and the warm-up), or keeping answers with no warm-up, so a tool's first call is computed and its second kept. */
import { serveWeb } from "../../src/surfaces/server.ts";

const real = process.env.WIT_BENCH_REAL === "1";
const server = await serveWeb({ root: process.env.WIT_E2E_ROOT as string, port: 0, ...(real ? { cacheMs: 10_000, warm: true } : { cacheMs: 10_000 }) });
process.stdout.write(`port ${(server.address() as { port: number }).port}\n`);
