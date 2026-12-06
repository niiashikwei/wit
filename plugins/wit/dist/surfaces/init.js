/**
 * `wit init`: turns on full hook timing in a project, whatever its language. It copies
 * hooks/wit-time.sh into the project's .claude/hooks/ and routes each hook command in
 * .claude/settings.json (and settings.local.json) through it. A backup of each settings file is
 * kept, and `--undo` puts the commands back. Nothing outside .claude/ changes.
 */
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const WRAP = 'bash "$CLAUDE_PROJECT_DIR"/.claude/hooks/wit-time.sh ';
/** The prefix earlier releases wrote; `--undo` still removes it and nothing wraps it again. */
const OLD_WRAP = WRAP.replace("wit-", "morpheus-"); // @legacy
const wrapped = (command        ) => [WRAP, OLD_WRAP].find((w) => command.startsWith(w));

/** Whether a hook command can be wrapped: one simple command, no shell operators of its own. */
export function wrappable(command        )          {
  const bare = command.replace(/'[^']*'|"[^"]*"/g, "''");
  return !/[|;&<>()`]|\$\(/.test(bare) && !/(wit|morpheus)-time\.sh/.test(command); // @legacy
}

/** A settings object with every wrappable hook command routed through the timer (or back, with undo). */
export function rewrite(settings                     , undo = false) {
  let changed = 0;
  const skipped           = [];
  for (const groups of Object.values(settings.hooks ?? {}))
    for (const g of Array.isArray(groups) ? groups : [])
      for (const h of Array.isArray(g?.hooks) ? g.hooks : []) {
        if (typeof h?.command !== "string") continue;
        if (undo) {
          const w = wrapped(h.command);
          if (w) {
            h.command = h.command.slice(w.length);
            changed++;
          }
        } else if (wrappable(h.command)) {
          h.command = WRAP + h.command;
          changed++;
        } else if (!wrapped(h.command)) skipped.push(h.command);
      }
  return { settings, changed, skipped };
}

export function init(root        , opts                                                     ) {
  const lines           = [];
  const claude = join(root, ".claude");
  if (!opts.undo && !opts.dryRun) {
    mkdirSync(join(claude, "hooks"), { recursive: true });
    const dest = join(claude, "hooks", "wit-time.sh");
    copyFileSync(opts.timer, dest);
    chmodSync(dest, 0o755);
    lines.push(`Copied the hook timer to ${dest}`);
  }
  for (const name of ["settings.json", "settings.local.json"]) {
    const file = join(claude, name);
    if (!existsSync(file)) continue;
    const text = readFileSync(file, "utf8");
    const { settings, changed, skipped } = rewrite(JSON.parse(text), opts.undo);
    for (const s of skipped) lines.push(`Left as is (shell operators): ${s}`);
    if (!changed) {
      lines.push(`${name}: nothing to ${opts.undo ? "restore" : "wrap"}`);
      continue;
    }
    lines.push(`${name}: ${opts.undo ? "restored" : "timing"} ${changed} hook command(s)`);
    if (opts.dryRun) continue;
    writeFileSync(`${file}.wit-bak`, text);
    writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`);
  }
  if (!opts.dryRun)
    lines.push(
      "Restart Claude Code sessions in this project: hooks load when a session starts.",
    );
  return lines;
}
