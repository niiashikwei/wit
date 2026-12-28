/**
 * Run alone, in a fresh process with --expose-gc (history-meta.test.ts): prints how many bytes of the heap fresh rows
 * keep once a 20 MB chunk their paths and oids were sliced from is gone. Its own process each time: within one, warmed
 * code reads the same slices as owning their text (the check reads 0 even for rows that keep them), so it can't be retried there.
 */
import { historyRows } from "../../src/collect/history-rows.ts";
import { openHistory } from "../../src/core/history.ts";

const gc = (globalThis as { gc?: () => void }).gc!;
const rows = historyRows(openHistory("/work/rows-kept", { path: null, filler: true }).db, null, () => "");
const write = () => {
  // A chunk as git streams it: 20 MB, every path and oid a slice of it.
  const chunk = "abcdefghij".repeat(2_000_000).toUpperCase();
  const at = (i: number, n: number) => chunk.slice(i * 1000, i * 1000 + n);
  rows.writeOps(Array.from({ length: 1000 }, (_, i) => ({ op: "span" as const, lineage: i + 1, path: at(i, 40), oid: at(i + 1000, 40), from: 0, to: null })));
};
gc();
const before = process.memoryUsage().heapUsed;
write();
gc();
process.stdout.write(`${process.memoryUsage().heapUsed - before} ${typeof rows.release}\n`);
