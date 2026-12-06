/**
 * `wit init --pre-push`: an opt-in git pre-push hook that runs the full local verification
 * (`npm run verify`) before every push, in place of CI. The hook is a marked block, so it sits
 * beside any pre-push script already there; installing twice changes nothing, and `--undo` removes
 * only the block (and the file, when nothing else is left in it).
 */
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";

const BEGIN = "# >>> wit pre-push >>>";
const END = "# <<< wit pre-push <<<";
const SHEBANG = "#!/bin/sh\n";

/** The block the hook runs: the command from the repository's top folder; a failure stops the push. */
export const block = (command: string) =>
  [
    BEGIN,
    "# Installed by `wit init --pre-push`; remove with `wit init --pre-push --undo`.",
    `(cd "$(git rev-parse --show-toplevel)" && ${command}) || { echo "wit: '${command}' failed, so the push was stopped (git push --no-verify skips this check)." >&2; exit 1; }`,
    END,
    "",
  ].join("\n");

/** The repository's hooks folder (honouring core.hooksPath), or an Error outside a git repository. */
export function hooksDir(root: string, git = "git"): string | Error {
  const r = spawnSync(git, ["-C", root, "rev-parse", "--git-path", "hooks"], { encoding: "utf8" });
  if (r.error) return r.error;
  if (r.status !== 0) return new Error(r.stderr.trim() || "not a git repository");
  const dir = r.stdout.trim();
  return isAbsolute(dir) ? dir : join(root, dir);
}

const strip = (text: string) => text.replace(new RegExp(`\\n?${BEGIN}[\\s\\S]*?${END}\\n?`), "\n");

/** Installs (or with undo removes) the pre-push block; returns what it did, one line each. */
export function prePush(root: string, opts: { undo?: boolean; dryRun?: boolean; command?: string } = {}): { code: number; lines: string[] } {
  const dir = hooksDir(root);
  if (dir instanceof Error) return { code: 2, lines: [`wit: no git repository at ${root} (${dir.message})`] };
  const file = join(dir, "pre-push");
  const text = existsSync(file) ? readFileSync(file, "utf8") : null;
  const has = text?.includes(BEGIN) ?? false;
  const say = (done: string, would: string) => (opts.dryRun ? `Would ${would}` : done);
  if (opts.undo) {
    if (!has) return { code: 0, lines: [`No Wit pre-push hook in ${file}; nothing to undo.`] };
    const rest = strip(text!);
    const empty = rest.replace(SHEBANG, "").trim() === "";
    if (!opts.dryRun) empty ? rmSync(file) : writeFileSync(file, rest.replace(/\n{3,}/g, "\n\n"));
    return { code: 0, lines: [empty ? say(`Removed ${file}.`, `remove ${file}.`) : say(`Removed Wit's block from ${file}; the rest of the hook is unchanged.`, `remove Wit's block from ${file}.`)] };
  }
  if (has) return { code: 0, lines: [`The Wit pre-push hook is already in ${file}.`] };
  const command = opts.command ?? "npm run verify";
  if (!opts.dryRun) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, text == null ? SHEBANG + block(command) : `${text.endsWith("\n") ? text : `${text}\n`}${block(command)}`);
    chmodSync(file, 0o755);
  }
  return {
    code: 0,
    lines: [
      text == null
        ? say(`Installed ${file}: every git push runs \`${command}\` first.`, `install ${file} to run \`${command}\` before every git push.`)
        : say(`Added Wit's block to ${file}: every git push runs \`${command}\` first.`, `add Wit's block to ${file} to run \`${command}\` before every git push.`),
      "Undo with `wit init --pre-push --undo`; skip once with `git push --no-verify`."],
  };
}
