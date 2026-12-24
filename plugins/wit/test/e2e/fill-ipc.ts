/**
 * S.fill: the e2e server's fill controller (DATA-15's partial fill in the browser), driven from the test
 * worker over the server child's IPC channel, so no test route ships in the server. The worker's side
 * is fillClient; the server's (serve.ts) is serveCalls.
 */
import type { FillController, Until } from "../../src/collect/fillControl.ts";

export type FillOp = "until" | "resume" | "reset" | "refs";
/** One call, as sent to the server child. */
export type FillCall = { id: number; op: FillOp; at?: Until };
/** Its reply: done, or why it failed. */
export type FillReply = { id: number; error?: string };

/** What a test drives the server's fill with (see FillController); each call settles once the server has done it. */
export interface FillClient {
  /** Fills until the range (the default range when none) reads the readiness, then holds. */
  until(at: Until): Promise<void>;
  /** Fills on to the end, telling the pages once even with nothing left to fill. */
  resume(): Promise<void>;
  /** Stops the fill, empties History and holds the next fill before its first step: a partial-fill test starts here. */
  reset(): Promise<void>;
  /** Reads the SDLC sources now and tells the pages: the way a spec announces a commit or tag it just made in S.root. */
  refs(): Promise<void>;
}

/** The server child's end of the channel, as the worker sees it. */
type Child = {
  /** Told of a send that fails (a closed channel) through `done`, never through an `error` event. */
  send(m: FillCall, done: (e: Error | null) => void): unknown;
  on(event: "message", fn: (r: FillReply) => void): unknown;
  on(event: "exit", fn: () => void): unknown;
};

/** The worker's side: each call sent with its own id and settled by the reply that carries it; a call still waiting when the child exits, or made after, fails. */
export function fillClient(child: Child): FillClient {
  let next = 0;
  const waiting = new Map<number, { ok: () => void; fail: (e: Error) => void }>();
  child.on("message", (r: FillReply) => {
    const w = waiting.get(r.id);
    if (!w) return;
    waiting.delete(r.id);
    if (r.error) w.fail(new Error(`the e2e server's fill: ${r.error}`));
    else w.ok();
  });
  child.on("exit", () => {
    for (const w of waiting.values()) w.fail(new Error("the e2e server exited during a fill call"));
    waiting.clear();
  });
  const call = (op: FillOp, at?: Until) =>
    new Promise<void>((ok, fail) => {
      const id = ++next;
      waiting.set(id, { ok, fail });
      child.send(at ? { id, op, at } : { id, op }, (e) => {
        if (!e || !waiting.delete(id)) return;
        fail(new Error(`the e2e server's channel is closed: ${e.message}`));
      });
    });
  return { until: (at) => call("until", at), resume: () => call("resume"), reset: () => call("reset"), refs: () => call("refs") };
}

/** The server's side of one call: done on its controller, then its reply. */
export async function runCall(fill: FillController, { id, op, at }: FillCall): Promise<FillReply> {
  try {
    await (op === "until" ? fill.until(at!) : fill[op]());
    return { id };
  } catch (e) {
    return { id, error: String((e as Error).stack ?? e) };
  }
}

/** Runs each call that arrives on the server's channel and sends back its reply; with no channel (npm run sim) there is no one to reply to. */
export function serveCalls(proc: { on(event: "message", fn: (m: FillCall) => void): unknown; send?: (r: FillReply) => unknown }, fill: FillController): void {
  proc.on("message", (m) => void runCall(fill, m).then((r) => proc.send?.(r)));
}
