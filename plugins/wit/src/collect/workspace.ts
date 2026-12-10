/**
 * The project switcher's choices (UI-15): the projects next to this one (sibling folders that are
 * git repositories), the projects Claude Code was used in most recently, and a native folder picker
 * (macOS, Windows, or zenity / kdialog on Linux) for anywhere else. A pasted path is checked to be a
 * folder before it is used.
 */
import { execFile } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { listProjects } from "../core/paths.ts";

export const MAX_SIBLINGS = 30;
export const MAX_RECENT = 10;
const tilde = (p: string, home = homedir()) => (p === home || p.startsWith(`${home}/`) ? `~${p.slice(home.length)}` : p);

/** Sibling folders that are git repositories, by name. */
export function siblings(root: string): { root: string; name: string }[] {
  const parent = dirname(root);
  let names: string[] = [];
  try {
    names = readdirSync(parent);
  } catch {
    return [];
  }
  return names
    .filter((n) => !n.startsWith(".") && join(parent, n) !== root && existsSync(join(parent, n, ".git")))
    .sort((a, b) => a.localeCompare(b))
    .slice(0, MAX_SIBLINGS)
    .map((name) => ({ root: join(parent, name), name }));
}

/** Where the switcher can go from `root`: siblings and recent projects, home shown as ~. */
export function projectChoices(root: string, recent = listProjects(), home = homedir()) {
  return {
    current: { root, name: basename(root), shown: tilde(root, home) },
    siblings: siblings(root).map((s) => ({ ...s, shown: tilde(s.root, home) })),
    recent: recent.filter((p) => p.root !== root && existsSync(p.root)).slice(0, MAX_RECENT).map((p) => ({ root: p.root, name: basename(p.root), shown: tilde(p.root, home), lastAt: p.lastAt })),
  };
}

/** A pasted path: `~/x` or absolute, and an existing folder; else why not. */
export function pastedPath(text: string, home = homedir()): { root: string } | { error: string } {
  const t = text.trim();
  const p = t === "~" ? home : t.startsWith("~/") ? join(home, t.slice(2)) : t;
  if (!p.startsWith("/")) return { error: "Paste a full path, such as ~/code/app or /Users/you/code/app." };
  const r = resolve(p);
  try {
    if (statSync(r).isDirectory()) return { root: r };
  } catch {
    /* falls through */
  }
  return { error: `${tilde(r, home)} is not a folder on this machine.` };
}

export interface PickerCommand {
  cmd: string;
  args: string[];
  env?: Record<string, string>;
}

const PROMPT = "Choose a project for Wit";

/** The native folder dialog's command for this platform, or null when there is none. */
export function pickerCommand(platform: string, has: (cmd: string) => boolean, startIn: string | null): PickerCommand | null {
  if (platform === "darwin") {
    const script = [
      "on run argv",
      `set p to "${PROMPT}"`,
      "if (count of argv) > 0 then return POSIX path of (choose folder with prompt p default location (POSIX file (item 1 of argv)))",
      "return POSIX path of (choose folder with prompt p)",
      "end run",
    ];
    return { cmd: "osascript", args: [...script.flatMap((line) => ["-e", line]), ...(startIn ? [startIn] : [])] };
  }
  if (platform === "win32") {
    const script = [
      "Add-Type -AssemblyName System.Windows.Forms",
      "$d = New-Object System.Windows.Forms.FolderBrowserDialog",
      `$d.Description = '${PROMPT}'`,
      "if ($env:WIT_START) { $d.SelectedPath = $env:WIT_START }",
      "if ($d.ShowDialog() -eq 'OK') { $d.SelectedPath }",
    ].join("; ");
    return { cmd: "powershell", args: ["-NoProfile", "-STA", "-Command", script], env: { WIT_START: startIn ?? "" } };
  }
  if (has("zenity")) return { cmd: "zenity", args: ["--file-selection", "--directory", `--title=${PROMPT}`, ...(startIn ? [`--filename=${startIn.replace(/\/?$/, "/")}`] : [])] };
  if (has("kdialog")) return { cmd: "kdialog", args: ["--getexistingdirectory", startIn ?? ".", "--title", PROMPT] };
  return null;
}

/** The picked folder from the dialog's output, without a trailing slash; null when cancelled. */
export function parsePicked(stdout: string): string | null {
  const path = stdout.trim();
  if (!path) return null;
  return path.length > 1 ? path.replace(/[\\/]+$/, "") : path;
}

export const onPath = (cmd: string, env: Record<string, string | undefined> = process.env) => (env.PATH ?? "").split(delimiter).some((dir) => dir && existsSync(join(dir, cmd)));

export type Run = (cmd: string, args: string[], env?: Record<string, string>) => Promise<{ code: number; stdout: string }>;

export const runProcess: Run = (cmd, args, env) =>
  new Promise((done) => execFile(cmd, args, { env: { ...process.env, ...env }, timeout: 10 * 60_000 }, (err, stdout) => done({ code: err ? 1 : 0, stdout: String(stdout) })));

export interface PickerDeps {
  run: Run;
  platform: string;
  has: (cmd: string) => boolean;
}
const REAL: PickerDeps = { run: runProcess, platform: process.platform, has: onPath };
let deps = REAL;
/** Tests swap the dialog for a fake; no argument puts the real one back. */
export function setPickerDeps(d: PickerDeps = REAL): void {
  deps = d;
}

/** Opens the native folder dialog; the folder chosen, or null when cancelled or there is no dialog. */
export async function pickFolder(startIn: string | null): Promise<{ root: string | null; error?: string }> {
  const c = pickerCommand(deps.platform, deps.has, startIn);
  if (!c) return { root: null, error: "No folder dialog on this machine: paste the path instead." };
  const r = await deps.run(c.cmd, c.args, c.env);
  return { root: r.code === 0 ? parsePicked(r.stdout) : null };
}
