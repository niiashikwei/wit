/**
 * A deterministic `git fast-import` stream: commits with the declared author and committer dates,
 * messages (trailers included), files with their content and mode, branches, merge parents, and
 * lightweight or annotated tags. The same commits and tags always give the same stream, so the same
 * object ids: one process writes a whole history, however many commits or paths it has.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { isolatedGitEnv } from "../../../src/core/gitenv.ts";
import type { FileValue } from "../scenario-types.ts";

export type StreamCommit = {
  /** A positive number naming the commit within the stream. */
  mark: number;
  branch: string;
  /** Author and committer time (ms; git keeps whole seconds). */
  at: number;
  msg: string;
  /** Marks of earlier commits: the first is the commit it builds on (its tree starts there), the rest are merged. None for a root commit. */
  parents: number[];
  files: Record<string, FileValue>;
  author?: readonly [name: string, email: string];
};
/** A tag on a commit: annotated when it has a message (and then its own time), lightweight otherwise. */
export type StreamTag = { name: string; mark: number; message?: string; at?: number };

const ADA = ["Ada", "ada@example.invalid"] as const;

const data = (s: string) => `data ${Buffer.byteLength(s)}\n${s}\n`;
const when = (at: number) => `${Math.floor(at / 1000)} +0000`;
/** A path as fast-import reads it: C-quoted when it starts with a quote or holds one, a backslash or a control character. */
export function quotePath(p: string): string {
  if (!/^"|[\\"\x00-\x1f]/.test(p)) return p;
  return `"${p.replace(/[\\"\x00-\x1f]/g, (c) => (c === "\\" || c === '"' ? `\\${c}` : c === "\n" ? "\\n" : c === "\t" ? "\\t" : `\\${c.charCodeAt(0).toString(8).padStart(3, "0")}`))}"`;
}

function change(path: string, v: FileValue): string {
  if (v === null) return `D ${quotePath(path)}\n`;
  const [mode, content] = typeof v === "string" ? ["100644", v] : [v.mode, v.content];
  return `M ${mode} inline ${quotePath(path)}\n${data(content)}`;
}

/** The fast-import stream for these commits (in order: parents first) and tags. */
export function stream(commits: readonly StreamCommit[], tags: readonly StreamTag[] = []): string {
  const out: string[] = [];
  for (const c of commits) {
    const [name, email] = c.author ?? ADA;
    const [from, ...merged] = c.parents;
    out.push(
      `commit refs/heads/${c.branch}\nmark :${c.mark}\nauthor ${name} <${email}> ${when(c.at)}\ncommitter ${name} <${email}> ${when(c.at)}\n${data(c.msg)}` +
        (from === undefined ? "" : `from :${from}\n`) +
        merged.map((m) => `merge :${m}\n`).join("") +
        Object.entries(c.files).map(([p, v]) => change(p, v)).join("") +
        "\n",
    );
  }
  for (const t of tags) {
    out.push(t.message === undefined ? `reset refs/tags/${t.name}\nfrom :${t.mark}\n\n` : `tag ${t.name}\nfrom :${t.mark}\ntagger ${ADA[0]} <${ADA[1]}> ${when(t.at ?? 0)}\n${data(t.message)}`);
  }
  return out.join("");
}

/** Git with no system or user configuration, so a build is the same on every machine, in the folder it is given. */
export const gitEnv = (): NodeJS.ProcessEnv => ({ ...isolatedGitEnv(process.env), GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" });
export const runGit = (dir: string, args: string[], input?: string) =>
  String(execFileSync("git", ["-c", "gc.auto=0", "-c", "maintenance.auto=false", ...args], { cwd: dir, env: gitEnv(), input, maxBuffer: 1 << 30 }));

/** A new repository in `dir` holding the stream, with `head` (a branch) checked out; `marks`, when named, gets each mark's commit. */
export function fastImport(dir: string, s: string, head = "main", marks?: string): void {
  mkdirSync(dir, { recursive: true });
  runGit(dir, ["init", "-q", "-b", head]);
  runGit(dir, ["fast-import", "--quiet", ...(marks ? [`--export-marks=${marks}`] : [])], s);
  runGit(dir, ["reset", "-q", "--hard"]);
}
