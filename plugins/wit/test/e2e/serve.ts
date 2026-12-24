/**
 * The e2e suite's server, run as a child process under the frozen clock (node --import ./clock.ts serve.ts):
 * Wit's own web server on WIT_E2E_ROOT, on WIT_PORT or a free port, which it prints as `port <n>` once listening.
 * Its History fill is driven by a fill controller, held before its first step when WIT_E2E_FILL=held, and
 * moved by S.fill's calls on the IPC channel the harness opens (fill-ipc.ts).
 */
import { fillController } from "../../src/collect/fillControl.ts";
import { serveWeb } from "../../src/surfaces/server.ts";
import { serveCalls } from "./fill-ipc.ts";

const port = Number(process.env.WIT_PORT || 0);
if (!Number.isInteger(port) || port < 0) throw new Error(`WIT_PORT must be a port number, not ${process.env.WIT_PORT}`);
const fill = fillController({ held: process.env.WIT_E2E_FILL === "held" });
const server = await serveWeb({ root: process.env.WIT_E2E_ROOT as string, port, pollMs: 60_000, beatMs: 60_000, fill });
serveCalls(process, fill);
process.stdout.write(`port ${(server.address() as { port: number }).port}\n`);
