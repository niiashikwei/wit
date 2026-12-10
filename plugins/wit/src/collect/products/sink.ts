/**
 * How a product that keeps logs and chats (a SourceAdapter) becomes a Product: its sources are read
 * into the store, each event written as Wit's own rows tagged with the product.
 * - A log is read on from where the last read stopped (write.ts, readNew); an unfinished last line waits.
 * - A document rewritten in place is read whole when its mark changes (kept in `meta`). Rows are
 *   keyed by id, so reading one again changes nothing that was already there.
 * - A document the product holds locked is skipped, and read on the next refresh.
 */
import { homedir, platform } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { getMeta, setMeta } from "../../core/store.ts";
import type { Parsed } from "../parse.ts";
import { apply, readNew } from "../write.ts";
import type { Family, ParsedEvent, Product, ProductContext, SourceAdapter } from "./port.ts";

const empty = (at: number): Parsed => ({ runs: [], results: [], prompts: [], usage: [], lastText: null, at });

/** When an event happened; null for one that carries no time (a result: it settles its call). */
function timeOf(e: ParsedEvent): number | null {
  switch (e.type) {
    case "usage": return e.usage.at;
    case "call": return e.call.at;
    case "prompt": return e.at;
    case "session": return e.session.endedAt ?? e.session.startedAt ?? null;
    default: return null;
  }
}

/**
 * One batch of a product's events (a log line, a document) as Wit's rows. A result has no time of
 * its own: it is taken as the latest time in its batch, else its call's start.
 */
export function toParsed(events: ParsedEvent[]): Parsed[] {
  const times = events.map(timeOf).filter((t): t is number => t !== null);
  const latest = times.length ? Math.max(...times) : null;
  const out: Parsed[] = [];
  for (const e of events) {
    const at = timeOf(e) ?? latest ?? 0;
    const p = empty(at);
    if (e.type === "usage") {
      const u = e.usage;
      p.usage.push({ messageId: u.messageId, session: u.session, branch: null, model: u.model, tokensIn: u.input + u.cacheWrite, tokensOut: u.output, tokensCached: u.cacheRead, tokensWrite: u.cacheWrite, tokensWrite1h: u.cacheWrite1h, work: 0, orchestration: 0, text: 0 });
    } else if (e.type === "call") {
      const c = e.call;
      p.runs.push({ id: c.id, kind: "tool", name: c.component, detail: c.toolId, session: c.session, branch: null, cwd: null, startedAt: c.at, durationMs: null, outcome: c.ok === null ? "running" : c.ok ? "ok" : "error", toolUseId: c.id, trigger: null, output: null });
    } else if (e.type === "result") {
      p.results.push({ toolUseId: e.callId, at, isError: !e.ok, agentId: null, chars: e.chars });
    } else if (e.type === "prompt") {
      p.prompts.push({ session: e.session, at: e.at, text: e.text });
    } else if (e.type === "session" && e.session.title) {
      p.titles = [{ session: e.session.id, title: e.session.title }];
    } else continue;
    out.push(p);
  }
  return out;
}

/** Writes a batch of a product's events into the store. */
export function writeEvents(db: DatabaseSync, family: Family, events: ParsedEvent[], file: string): void {
  for (const p of toParsed(events)) apply(db, p, undefined, file, family);
}

/** A product read from its sources. `adapter` names them for a project and home. */
export function sourceProduct(family: Family, adapter: (ctx: ProductContext) => SourceAdapter, needsHome = true): Product {
  return {
    family,
    needsHome,
    ingest(db, ctx) {
      let read = 0;
      for (const s of adapter(ctx).sources()) {
        if (s.kind !== "snapshot") {
          read += readNew(db, s.path, (line) => writeEvents(db, family, s.parser.parse(line), s.path));
          continue;
        }
        const mark = s.mark();
        const key = `mark:${s.path}`;
        if (mark === null || mark === getMeta(db, key)) continue;
        let events: ParsedEvent[];
        try {
          events = s.read();
        } catch {
          continue; // busy or locked: read it on the next refresh
        }
        writeEvents(db, family, events, s.path);
        setMeta(db, key, mark);
        read++;
      }
      return read;
    },
  };
}

type Env = Record<string, string | undefined>;

/** Where desktop apps keep their settings: ~/Library/Application Support, %APPDATA%, or ~/.config. */
export function appConfigDir(home: string, env: Env = process.env, os: string = platform()): string {
  if (os === "darwin") return join(home, "Library", "Application Support");
  if (os === "win32") return env.APPDATA ?? join(home, "AppData", "Roaming");
  return env.XDG_CONFIG_HOME ?? join(home, ".config");
}

/** Codex's home folder: CODEX_HOME when the home is the real one, else <home>/.codex. */
export const codexDir = (home: string, env: Env = process.env) => (home === homedir() && env.CODEX_HOME) || join(home, ".codex");

/** Each VS Code build's workspace storage, where Copilot keeps its chats. */
export const vscodeStorage = (config: string) => ["Code", "Code - Insiders", "VSCodium"].map((app) => join(config, app, "User", "workspaceStorage"));
