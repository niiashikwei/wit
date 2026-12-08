/**
 * Apply and undo an Action's change. Every Apply writes one Claude config file only: the project's
 * CLAUDE.md, .claude/settings.json or .claude/agents/*.md, or the same under your ~/.claude. It
 * first backs up the file's exact bytes (or that it didn't exist) under Wit's data home, and
 * refuses when the file changed since the diff you saw. Undo puts those bytes back, and refuses
 * when the file was edited after Wit wrote it. Applying again is a no-op. Never run from MCP or a
 * hook: only the dashboard's POST (x-wit header, local origin) and `wit apply` / `wit undo`.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
                                                                 
import { slug, witHome } from "../core/paths.js";

/** The files an Apply may write, for a project and Claude Code's home. */
export function allowed(file        , root        , home        )          {
  const f = resolve(file);
  const under = (dir        , name        ) => {
    const rel = relative(resolve(dir), f);
    return !rel.startsWith("..") && !rel.includes(`..${sep}`) && name.test(rel.split(sep).join("/"));
  };
  return under(root, /^(CLAUDE\.md|\.claude\/settings\.json|\.claude\/agents\/[\w.:-]+\.md)$/) || under(home, /^(CLAUDE\.md|settings\.json|agents\/[\w.:-]+\.md)$/);
}

export const hash = (text               ) => (text == null ? "none" : createHash("sha256").update(text).digest("hex").slice(0, 16));
const readOrNull = (f        ) => (existsSync(f) ? readFileSync(f, "utf8") : null);

/** Where an action's backups go: Wit's data home, per project. */
export const backupDir = (root        ) => join(witHome(), "backups", slug(resolve(root)));

                      
               
               
              
                     
 

/**
 * Applies one action. `expect` is the hash of the file as the diff showed it: a change since then
 * refuses. Returns the new state and what happened.
 */
export function applyAction(a        , ctx     , expect         )                                                                                             {
  if (a.do !== "apply" || !a.change) throw new Error(`${a.id} has nothing to apply: ${a.do === "copy" ? "copy its snippet" : "practise it"} instead.`);
  const { file, after } = a.change;
  if (!allowed(file, ctx.root, ctx.home)) throw new Error(`Refused: ${file} is not a Claude config file Wit may change.`);
  const now = readOrNull(file);
  const prior = ctx.state.items[a.id];
  if (now === after) {
    // Idempotent: already in place, so no second backup and no write.
    const state = prior && prior.status !== "suggested" && prior.status !== "dismissed" ? ctx.state : { ...ctx.state, items: { ...ctx.state.items, [a.id]: { status: "applied"         , at: ctx.now, snapshot: a, wrote: after } } };
    return { state, result: "already", file, backup: prior?.backup ?? null };
  }
  if (now !== a.change.before) throw new Error(`Refused: ${file} changed since Wit read it. Open the action again to see the current diff.`);
  if (expect && expect !== hash(now)) throw new Error(`Refused: ${file} changed since you saw the diff. Look at the new diff first.`);
  const dir = backupDir(ctx.root);
  mkdirSync(dir, { recursive: true });
  const backup = join(dir, `${a.id.replace(/[^\w.-]/g, "_")}-${ctx.now}.json`);
  writeFileSync(backup, JSON.stringify({ file, existed: now != null, content: now == null ? null : readFileSync(file).toString("base64"), at: ctx.now }));
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, after);
  return { state: { ...ctx.state, items: { ...ctx.state.items, [a.id]: { status: "applied", at: ctx.now, backup, snapshot: { ...a, status: "applied" }, wrote: after } } }, result: "applied", file, backup };
}

/** Undoes an applied action from its backup: the exact bytes back, or the file removed if Wit made it. */
export function undoAction(id        , ctx     , opts                      = {})                                                                      {
  const r = ctx.state.items[id];
  if (!r?.backup || !existsSync(r.backup)) throw new Error(`Nothing to undo for ${id}: it wasn't applied by Wit, or its backup is gone.`);
  const b = JSON.parse(readFileSync(r.backup, "utf8"))                                                              ;
  if (!allowed(b.file, ctx.root, ctx.home)) throw new Error(`Refused: ${b.file} is not a Claude config file Wit may change.`);
  if (!opts.force && r.wrote != null && readOrNull(b.file) !== r.wrote) throw new Error(`Refused: ${b.file} was edited after Wit changed it. Undo by hand, or pass --force to restore the backup anyway.`);
  let restored                     ;
  if (b.existed) ((restored = "bytes"), writeFileSync(b.file, Buffer.from(b.content , "base64")));
  else ((restored = "removed"), existsSync(b.file) && unlinkSync(b.file));
  const items = { ...ctx.state.items, [id]: { status: "suggested"         , at: ctx.now } };
  return { state: { ...ctx.state, items }, file: b.file, restored };
}
