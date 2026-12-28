/**
 * The detached filler's own entry (DATA-15): `node filler-bin.js history-fill --project <root> [--take=…]`, which
 * spawnFiller starts. It loads the fill alone: cli.js's whole graph (the server, MCP, the views and the
 * dashboard) was some 16 MB of the filler's RSS it never used (PERF-8's filler RSS).
 */
import { parseArgs } from "node:util";
import { projectRoot } from "../core/paths.ts";
import { historyFill, parseTake } from "./filler.ts";

/** Reads the filler's arguments and fills the project, with the leases seen stuck handed on; the fill's exit code. */
export async function fillerMain(argv: string[], fill = historyFill): Promise<number> {
  const { values } = parseArgs({ args: argv.slice(1), options: { project: { type: "string" }, take: { type: "string" } } });
  return fill(projectRoot(values.project), { take: parseTake(values.take) });
}

if (import.meta.main) process.exitCode = await fillerMain(process.argv.slice(2));
