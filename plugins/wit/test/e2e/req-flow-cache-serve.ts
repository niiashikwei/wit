/**
 * The cache spec's own server (req-flow-cache.spec.ts): Wit's web server on WIT_E2E_ROOT as `wit serve`
 * runs it (slow answers kept 10 s and warmed, PERF-5), on a free port printed as `port <n>`. Run
 * without the frozen clock, so the 10-second window really lapses; polls every 300 ms for new lines.
 */
import { project, refresh } from "../../src/surfaces/api.ts";
import { serveWeb } from "../../src/surfaces/server.ts";

const root = process.env.WIT_E2E_ROOT as string;
// As `wit serve` does: read the transcripts first, then serve.
refresh(project(root), 0);
const server = await serveWeb({ root, port: 0, cacheMs: 10_000, warm: true, pollMs: 300 });
process.stdout.write(`port ${(server.address() as { port: number }).port}\n`);
