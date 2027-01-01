/**
 * Shared harness for the token optimizer's tests: runs Wit's hooks and scripts exactly as Claude
 * Code does (a fresh `node` process with JSON on stdin) against an isolated WIT_HOME and HOME.
 *
 * They run the TypeScript sources (Node strips the types), which is what dist/ is built from and
 * what the coverage gate measures; perf.test.ts and packaging.test.ts run the built dist/ itself.
 * WIT_TEST_DIST=1 runs every test against dist/ instead.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const REPO = join(import.meta.dirname, "..", "..", "..");
export const PLUGIN = join(REPO, "plugins", "wit");
const built = !!process.env.WIT_TEST_DIST;
const at = (dir: string) => join(PLUGIN, built ? "dist" : "src", built ? dir.replace(/\.ts$/, ".js") : dir);
export const HOOK = at("hooks/run.ts");
export const TUNER = at("hooks/tuner.ts");
export const STATUSLINE = at("surfaces/statusline.ts");
export const UPDATE = at("surfaces/update.ts");
export const CLI = at("surfaces/cli.ts");
export const DIST_HOOK = join(PLUGIN, "dist", "hooks", "run.js");
export const DIST_TUNER = join(PLUGIN, "dist", "hooks", "tuner.js");

/**
 * Each command line a `/wit:*` command or a skill gives Claude that starts a built script through the Node launcher:
 * the whole line up to its arguments, the flags it passes Node, the script under dist/ and the arguments that are
 * plain words (`report`, `bench plan`, `auto on`) or `--dry-run`.
 */
export function launcherLines(text: string): { line: string; flags: string; script: string; args: string }[] {
  const line = /sh "\$\{CLAUDE_PLUGIN_ROOT\}\/bin\/wit-node"((?: --[\w=-]+)*) "\$\{CLAUDE_PLUGIN_ROOT\}\/dist\/([\w/]+\.js)"(?: ([a-z]+(?: (?:init|plan|on))?|--dry-run))?/g;
  return [...text.matchAll(line)].map((m) => ({ line: m[0], flags: m[1]!.trim(), script: m[2]!, args: m[3] ?? "" }));
}

const made: string[] = [];
process.on("exit", () => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

export const tempDir = (prefix: string) => {
  const d = mkdtempSync(join(tmpdir(), prefix));
  made.push(d);
  return d;
};

export interface Run {
  status: number | null;
  stdout: string;
  stderr: string;
  elapsed: number;
}

export type Json = Record<string, any>;

export class Wit {
  home = tempDir("wit-home-");
  work = tempDir("wit-work-");
  env: Record<string, string | undefined>;
  big: string;
  small: string;
  elapsed = 0;

  constructor() {
    this.env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("WIT_") && !k.startsWith("MORPHEUS_"))); // @legacy: old variable names
    this.env.WIT_HOME = this.home;
    this.env.HOME = tempDir("wit-userhome-"); // isolates ~/.claude.json
    this.env.CLAUDE_CONFIG_DIR = join(this.env.HOME, ".claude"); // no real marketplaces
    this.env.WIT_UPDATE_CHECK = "off"; // update tests turn it back on
    this.env.WIT_HISTORY_FILL = "off"; // no History filler, unless a test that fills asks for one (DATA-15)
    this.big = this.makeFile("secret_customer_file.py", 3000);
    this.small = this.makeFile("small.py", 1);
  }

  makeFile(name: string, lines: number, line = "x = 1  # some padding text here\n") {
    const p = join(this.work, name);
    writeFileSync(p, line.repeat(lines));
    return p;
  }

  // ---- running scripts
  run(script: string, args: string[] = [], opts: { stdin?: string; env?: Json; check?: boolean } = {}): Run {
    const env = { ...this.env, ...(opts.env ?? {}) };
    for (const [k, v] of Object.entries(env)) if (v === undefined) delete env[k];
    const start = performance.now();
    const r = spawnSync(process.execPath, [script, ...args], { input: opts.stdin ?? "", encoding: "utf8", env });
    this.elapsed = performance.now() - start;
    if (opts.check ?? true) assert.equal(r.status, 0, r.stderr);
    return { status: r.status, stdout: r.stdout, stderr: r.stderr, elapsed: this.elapsed };
  }

  hook(event: string, payload: unknown, env: Json = {}): Json | null {
    const r = this.run(HOOK, [event], { stdin: JSON.stringify(payload), env });
    assert.equal(r.stderr, "");
    return r.stdout ? JSON.parse(r.stdout) : null;
  }

  read(path: string, sid = "s1", ti: Json = {}) {
    return this.hook("pre_read", { session_id: sid, tool_input: { file_path: path, ...ti } });
  }

  post(tool: string, toolInput: unknown, response: unknown, sid = "s1") {
    return this.hook("post_tool", { session_id: sid, tool_name: tool, tool_input: toolInput, tool_response: response });
  }

  tuner(...args: string[]) {
    return this.run(TUNER, args);
  }

  /** `wit audit <work>` findings. */
  audit(): Json[] {
    return JSON.parse(this.run(CLI, ["audit", this.work]).stdout).findings;
  }

  /** `wit tokens` output. */
  tokens(): string {
    return this.run(CLI, ["tokens"]).stdout;
  }

  // ---- data
  rawMetrics(): string {
    try {
      return readFileSync(join(this.home, "metrics.jsonl"), "utf8");
    } catch {
      return "";
    }
  }

  events(): Json[] {
    return this.rawMetrics()
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  }

  tuning(): Json {
    return JSON.parse(readFileSync(join(this.home, "tuning.json"), "utf8"));
  }

  setTuning(values: Json) {
    writeFileSync(join(this.home, "tuning.json"), JSON.stringify(values));
  }

  appendEvents(...events: Json[]) {
    const ts = Math.floor(Date.now() / 1000);
    appendFileSync(join(this.home, "metrics.jsonl"), events.map((e) => JSON.stringify({ ts, ...e }) + "\n").join(""));
  }
}

/** Waits up to `timeout` ms for `cond` to hold. */
export async function waitFor(cond: () => boolean, timeout = 10_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try {
      if (cond()) return true;
    } catch {
      /* not yet */
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
}
