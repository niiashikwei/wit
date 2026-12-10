/**
 * Apply and undo an Action's change. Every Apply writes one Claude config file only: the project's
 * CLAUDE.md, .claude/settings.json or .claude/agents/*.md, or the same under your ~/.claude. It
 * first backs up the file's exact bytes (or that it didn't exist) under Wit's data home, and
 * refuses when the file changed since the diff you saw. Undo puts those bytes back, and refuses
 * when the file was edited after Wit wrote it. Applying again is a no-op. Never run from MCP or a
 * hook: only the dashboard's POST (x-wit header, local origin) and `wit apply` / `wit undo`.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import type { Action, ActionRecord, ActionState } from "../improve/actions.ts";
import { slug, witHome } from "../core/paths.ts";

/** The files an Apply may write, for a project and Claude Code's home. */
export function allowed(file: string, root: string, home: string): boolean {
  const f = resolve(file);
  const under = (dir: string, name: RegExp) => {
    const rel = relative(resolve(dir), f);
    return !rel.startsWith("..") && !rel.includes(`..${sep}`) && name.test(rel.split(sep).join("/"));
  };
  return under(root, /^(CLAUDE\.md|\.claude\/settings\.json|\.claude\/agents\/[\w.:-]+\.md)$/) || under(home, /^(CLAUDE\.md|settings\.json|agents\/[\w.:-]+\.md)$/);
}

/**
 * The files an agent, skill or hook switch may write (PRAC-25): the project's own settings, its
 * local settings, Wit's config and Wit's stash of switched-off hooks. Never the home folder.
 */
export function itemFileAllowed(file: string, root: string): boolean {
  const rel = relative(resolve(root), resolve(file));
  return /^\.claude[\\/](settings\.json|settings\.local\.json|wit\.json|wit-disabled-hooks\.json)$/.test(rel);
}

export const hash = (text: string | null) => (text == null ? "none" : createHash("sha256").update(text).digest("hex").slice(0, 16));
const readOrNull = (f: string) => (existsSync(f) ? readFileSync(f, "utf8") : null);

/** Where an action's backups go: Wit's data home, per project. */
export const backupDir = (root: string) => join(witHome(), "backups", slug(resolve(root)));

export interface Ctx {
  root: string;
  home: string;
  now: number;
  state: ActionState;
}

/**
 * Applies one action. `expect` is the hash of the file as the diff showed it: a change since then
 * refuses. Returns the new state and what happened.
 */
export function applyAction(a: Action, ctx: Ctx, expect?: string): { state: ActionState; result: "applied" | "already"; file: string; backup: string | null } {
  if (a.do !== "apply" || !a.change) throw new Error(`${a.id} has nothing to apply: ${a.do === "copy" ? "copy its snippet" : "practise it"} instead.`);
  const { file, after } = a.change;
  if (!allowed(file, ctx.root, ctx.home)) throw new Error(`Refused: ${file} is not a Claude config file Wit may change.`);
  const now = readOrNull(file);
  const prior = ctx.state.items[a.id];
  if (now === after) {
    // Idempotent: already in place, so no second backup and no write.
    const state = prior && prior.status !== "suggested" && prior.status !== "dismissed" ? ctx.state : { ...ctx.state, items: { ...ctx.state.items, [a.id]: { status: "applied" as const, at: ctx.now, snapshot: a, wrote: after } } };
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

export interface FileChange {
  file: string;
  before: string | null;
  /** The new text; null removes the file. */
  after: string | null;
}

/**
 * Writes several files as one change (an item switch): every file is checked against what was
 * read, backed up (its exact bytes, or that it didn't exist) in one backup, then written. Undone
 * as one by undoAction.
 */
export function applyFiles(id: string, changes: FileChange[], ctx: Ctx, extra: Record<string, unknown> = {}): { state: ActionState; backup: string } {
  for (const c of changes) {
    if (!itemFileAllowed(c.file, ctx.root)) throw new Error(`Refused: ${c.file} is not a file Wit may change.`);
    if (readOrNull(c.file) !== c.before) throw new Error(`Refused: ${c.file} changed while Wit was writing it. Try again.`);
  }
  const dir = backupDir(ctx.root);
  mkdirSync(dir, { recursive: true });
  const backup = join(dir, `${id.replace(/[^\w.-]/g, "_")}-${ctx.now}.json`);
  const files = changes.map((c) => ({ file: c.file, existed: c.before != null, content: c.before == null ? null : readFileSync(c.file).toString("base64") }));
  writeFileSync(backup, JSON.stringify({ files, at: ctx.now }));
  for (const c of changes) {
    if (c.after == null) unlinkSync(c.file);
    else (mkdirSync(dirname(c.file), { recursive: true }), writeFileSync(c.file, c.after));
  }
  const wroteFiles = Object.fromEntries(changes.map((c) => [c.file, c.after]));
  return { state: { ...ctx.state, items: { ...ctx.state.items, [id]: { status: "applied", at: ctx.now, backup, wroteFiles, ...extra } } }, backup };
}

/** Undoes an applied action from its backup: the exact bytes back, or the file removed if Wit made it. */
export function undoAction(id: string, ctx: Ctx, opts: { force?: boolean } = {}): { state: ActionState; file: string; restored: "bytes" | "removed" } {
  const r = ctx.state.items[id];
  if (!r?.backup || !existsSync(r.backup)) throw new Error(`Nothing to undo for ${id}: it wasn't applied by Wit, or its backup is gone.`);
  const raw = JSON.parse(readFileSync(r.backup, "utf8"));
  if (Array.isArray(raw.files)) return undoFiles(id, raw.files, r, ctx, opts);
  const b = raw as { file: string; existed: boolean; content: string | null };
  if (!allowed(b.file, ctx.root, ctx.home)) throw new Error(`Refused: ${b.file} is not a Claude config file Wit may change.`);
  if (!opts.force && r.wrote != null && readOrNull(b.file) !== r.wrote) throw new Error(`Refused: ${b.file} was edited after Wit changed it. Undo by hand, or pass --force to restore the backup anyway.`);
  let restored: "bytes" | "removed";
  if (b.existed) ((restored = "bytes"), writeFileSync(b.file, Buffer.from(b.content!, "base64")));
  else ((restored = "removed"), existsSync(b.file) && unlinkSync(b.file));
  const items = { ...ctx.state.items, [id]: { status: "suggested" as const, at: ctx.now } };
  return { state: { ...ctx.state, items }, file: b.file, restored };
}

type Saved = { file: string; existed: boolean; content: string | null };
/** Undoes a several-file change: every file back to its exact bytes, or removed if Wit made it. */
function undoFiles(id: string, files: Saved[], r: ActionRecord, ctx: Ctx, opts: { force?: boolean }) {
  for (const b of files) {
    if (!itemFileAllowed(b.file, ctx.root)) throw new Error(`Refused: ${b.file} is not a file Wit may change.`);
    if (!opts.force && r.wroteFiles && readOrNull(b.file) !== r.wroteFiles[b.file]) throw new Error(`Refused: ${b.file} was edited after Wit changed it. Undo by hand, or pass --force to restore the backup anyway.`);
  }
  for (const b of files) {
    if (b.existed) writeFileSync(b.file, Buffer.from(b.content!, "base64"));
    else rmSync(b.file, { force: true });
  }
  const items = { ...ctx.state.items, [id]: { status: "suggested" as const, at: ctx.now } };
  return { state: { ...ctx.state, items }, file: files[0]!.file, restored: "bytes" as const };
}
