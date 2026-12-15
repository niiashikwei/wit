/**
 * The e2e suite's server, run as a child process under the frozen clock (node --import ./clock.ts serve.ts):
 * Wit's own web server on WIT_E2E_ROOT, on a free port, which it prints as `port <n>` once listening.
 */
import { serveWeb } from "../../src/surfaces/server.ts";

const server = await serveWeb({ root: process.env.WIT_E2E_ROOT as string, port: 0, pollMs: 60_000, beatMs: 60_000 });
process.stdout.write(`port ${(server.address() as { port: number }).port}\n`);
