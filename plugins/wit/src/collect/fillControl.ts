/**
 * The fill controller (DATA-15): the seam a browser test drives a partial fill through, never a
 * production server's. A server given one (`serveWeb({fill})`) binds it to its root, and every
 * in-process fill of that root asks its gate before each step: held, the fill waits there; told to
 * fill `until` a range reads a readiness, it holds once the range does; resumed, it fills on. `reset`
 * stops the fill and empties History, so a test starts from nothing, and `refs` reads the SDLC sources
 * now and tells the pages: the way a test announces a commit or tag it just made.
 */
import { type Readiness, readiness } from "../analyze/history/readiness.ts";
import { settled } from "./ensure.ts";
import { emptyHistory, type Gate, type GateContext, holdFill } from "./filler.ts";
import { currentRange } from "./history-tier0.ts";
import { emitHistory } from "./signal.ts";

const ORDER: readonly Readiness[] = ["tier0", "tier1", "tier2", "complete"];

/** Where a fill holds: once a range (two commits by SHA or tag; the default range when none) reads `readiness`. */
export type Until = { range?: { from: string; to: string }; readiness: Readiness };
/** What a server gives the controller it binds: its read of the SDLC sources, made now, and a word to its open pages. */
export type Serving = { read: () => void; push: () => void };

export interface FillController {
  /** Gates `root`'s in-process fills, reading and telling through `serving`, until the returned function is called, which stops a fill held then. */
  bind(root: string, serving: Serving): () => void;
  /** Fills until the range reads the readiness, then holds; settles once it holds, or once the fill ends short of it. */
  until(at: Until): Promise<void>;
  /** Fills on to the end and tells the pages once, even with nothing left to fill; settles when the fill ends. */
  resume(): Promise<void>;
  /** Stops the fill, empties History and holds the next fill before its first step (started by a read now). */
  reset(): Promise<void>;
  /** Reads the SDLC sources now and tells the pages: a commit or tag just made reaches History. */
  refs(): void;
}

/** A fill controller, holding every fill before its first step when `held`. */
export function fillController({ held = false }: { held?: boolean } = {}): FillController {
  let hold: Until | "held" | null = held ? "held" : null;
  let stopping = false;
  let root = "";
  let serving: Serving;
  const waiting: (() => void)[] = [];
  const holding: (() => void)[] = [];
  const wake = () => {
    for (const w of waiting.splice(0)) w();
  };
  const gate: Gate = async (at) => {
    for (;;) {
      if (stopping) return false;
      if (!holds(hold, at)) return true;
      for (const h of holding.splice(0)) h();
      await new Promise<void>((r) => waiting.push(r));
    }
  };
  /** Moves the hold, wakes a waiting fill to look again, and reads, which starts a fill when there is work and none runs. */
  const move = (to: Until | null) => {
    hold = to;
    wake();
    serving.read();
  };
  return {
    bind(r, s) {
      root = r;
      serving = s;
      const unhold = holdFill(r, gate);
      return () => {
        unhold();
        // A fill held here stops, rather than waiting for a server that has gone.
        stopping = true;
        wake();
      };
    },
    async until(at) {
      const held = new Promise<void>((r) => holding.push(r));
      move(at);
      await Promise.race([held, settled(root)]);
    },
    async resume() {
      move(null);
      emitHistory(root);
      await settled(root);
    },
    async reset() {
      hold = "held";
      stopping = true;
      wake();
      await settled(root);
      stopping = false;
      if (!emptyHistory(root)) throw new Error("another filler holds history.db's fill lease: History not emptied");
      serving.read();
    },
    refs() {
      serving.read();
      serving.push();
    },
  };
}

/** Whether a fill holds where it is: always when held, never when free, else once the range reads the readiness asked for. */
export function holds(hold: Until | "held" | null, at: GateContext): boolean {
  if (hold === null) return false;
  if (hold === "held") return true;
  const range = hold.range ? named(at, hold.range) : positions(currentRange(at, at.limits));
  const now = range && readiness(at.db, range);
  return !!now && ORDER.indexOf(now) >= ORDER.indexOf(hold.readiness);
}

const positions = (r: { from: { pos: number }; to: { pos: number } } | null) => r && { from: r.from.pos, to: r.to.pos };

/** A range named by two commits, as positions History holds; null when git can't name one or History doesn't hold it on the main line. */
function named(at: GateContext, range: { from: string; to: string }) {
  const pos = (rev: string) => {
    const r = at.git(at.root, ["rev-parse", "--verify", "--quiet", `${rev}^{commit}`]);
    if (!r.ok) return undefined;
    return (at.db.prepare("select pos from commits_pos where sha = ?").get(r.stdout.trim()) as { pos: number } | undefined)?.pos;
  };
  const from = pos(range.from);
  const to = pos(range.to);
  return from === undefined || to === undefined ? null : { from, to };
}
