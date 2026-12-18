/**
 * `npm run sim -- [small|large] [folder]`: builds the simulated project (test/sim/project.ts) in a new
 * throwaway folder, or in `folder`, and serves Wit's dashboard on it under the e2e clock, so its
 * numbers are as the tests see them. Prints the address; Ctrl+C stops it. Nothing outside the folder
 * is read or written: Claude Code's, Codex's and Gemini's homes and Wit's data all live inside it.
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { envFor, seedProject } from "../e2e/fixtures.ts";
import { simulate, SIZES, type Size } from "./project.ts";

const size = (process.argv[2] ?? "small") as Size;
if (!(size in SIZES)) throw new Error(`size is small or large, not ${size}`);
const tmp = process.argv[3] ? (mkdirSync(process.argv[3], { recursive: true }), realpathSync(process.argv[3])) : realpathSync(mkdtempSync(join(tmpdir(), `wit-sim-${size}-`)));
const t0 = performance.now();
let made: ReturnType<typeof simulate> | undefined;
const root = await seedProject(tmp, { codex: true, otherProject: true, bench: true, extra: (r, t) => { made = simulate(r, t, size); } });
process.stdout.write(`Built the ${size} project in ${((performance.now() - t0) / 1000).toFixed(1)} s: ${root} (${made!.files} modules, ${made!.branches} branches)\n`);
const env = { ...envFor(tmp, root), WIT_DB: join(tmp, "data", "wit.db"), PATH: process.env.PATH!, WIT_PORT: process.env.WIT_PORT ?? "" };
const e2e = join(import.meta.dirname, "..", "e2e");
const child = spawn(process.execPath, ["--no-warnings", "--import", join(e2e, "clock.ts"), join(e2e, "serve.ts")], { env, stdio: ["ignore", "pipe", "inherit"] });
child.stdout!.on("data", (c) => {
  const m = String(c).match(/port (\d+)/);
  if (m) process.stdout.write(`Wit is serving it at http://localhost:${m[1]}/ (Ctrl+C to stop)\n`);
});
process.on("SIGINT", () => { child.kill(); process.exit(0); });
