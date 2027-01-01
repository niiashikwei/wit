/**
 * What every SourceAdapter promises, whatever tool it reads. Each adapter's own test calls this
 * with a populated fixture, so a new adapter can be swapped in for any other (Liskov).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { ingest } from "../src/collect/ingest.ts";
import { type Family, type LineParser, type LineSource, type ParsedEvent, PRODUCT_LABEL, type SnapshotSource, type SourceAdapter } from "../src/collect/products/port.ts";
import { sourceProduct, toParsed } from "../src/collect/products/sink.ts";
import { unread } from "../src/collect/unread.ts";
import { openStore } from "../src/core/store.ts";

/**
 * An adapter that reads logs also declares `splitRead` for them, and each reader `oddContent` for its
 * records: both give a test's body, so the test is named and tagged (`// @req`) where it is declared.
 * @param make a fixture with activity
 * @param makeEmpty a project with none
 * @param makeJunk for adapters that read documents: a fixture whose documents can't be read as its product writes them
 */
export function sourceAdapterContract(name: string, make: () => SourceAdapter, makeEmpty: () => SourceAdapter, makeJunk?: () => SourceAdapter) {
  test(`${name} contract: every source exists; a log has a parser, a document a mark and events`, () => {
    const sources = make().sources();
    assert.ok(sources.length > 0, "the populated fixture yields sources");
    for (const s of sources) {
      assert.ok(existsSync(s.path), s.path);
      if (s.kind === "snapshot") {
        assert.equal(typeof s.mark(), "string");
        assert.ok(Array.isArray(s.read()));
      } else {
        assert.equal(typeof s.parser.parse, "function");
      }
    }
  });

  test(`${name} contract: parsers never throw, and return no events for junk`, () => {
    for (const s of make().sources()) {
      if (s.kind === "snapshot") continue;
      for (const junk of ["", "{", "null", "[]", "42", '{"type":"assistant"}', "\u0000"]) {
        assert.deepEqual(s.parser.parse(junk), [], JSON.stringify(junk));
      }
    }
  });

  if (makeJunk) {
    test(`${name} contract: a document that can't be read says so (DATA-17): it throws, and is never an empty one`, () => {
      const sources = makeJunk().sources();
      assert.ok(sources.length > 0, "the junk fixture yields sources");
      for (const s of sources) if (s.kind === "snapshot") assert.throws(() => s.read(), s.path);
    });
  }

  test(`${name} contract: a project with no activity has no sources`, () => {
    assert.deepEqual(makeEmpty().sources(), []);
  });

  test(`${name} contract: names a family`, () => {
    assert.ok(make().family in PRODUCT_LABEL);
  });
}

/**
 * What an adapter that reads logs promises (PROD-8, PROD-10): a log read in two parts, its parser
 * resumed with what the first part's remembered, gives the same rows as one read, wherever the
 * parts meet. Gives the test's body.
 * @param make a fixture with activity
 */
export function splitRead(make: () => SourceAdapter): () => void {
  return () => {
    const rows = (parser: LineParser, lines: string[]) => lines.flatMap((l) => toParsed(parser.parse(l)));
    let logs = 0;
    make().sources().forEach((s, i) => {
      if (s.kind === "snapshot") return;
      logs++;
      const lines = readFileSync(s.path, "utf8").split("\n").filter(Boolean);
      // A refresh makes its own parser: the same source, asked for again.
      const parser = () => (make().sources()[i] as LineSource).parser;
      const whole = rows(parser(), lines);
      for (let split = 1; split < lines.length; split++) {
        const first = parser(), second = parser();
        const head = rows(first, lines.slice(0, split));
        second.resume?.(first.state?.() ?? null);
        assert.deepEqual([...head, ...rows(second, lines.slice(split))], whole, `${s.path}, the first ${split} lines first`);
      }
    });
    assert.ok(logs > 0, "the fixture has a log to split");
  };
}

/** Values a well-formed record can hold where a reader expects something else. */
const ODD: unknown[] = [null, 0, -1, 42, 1e21, NaN, "", "x", "\\'", "{", [], [null], [[]], ["a.sh"], {}, { text: null }, true, "9".repeat(400), { a: { b: null } }, "*** Begin Patch\n*** Update File: \n", 'tools.x( cmd: "\\q"', 'await tools.exec_command({cmd: "a\\$b"})'];

/** Every place in a value: the path of keys to it. */
function places(v: unknown, at: (string | number)[] = []): (string | number)[][] {
  if (v === null || typeof v !== "object") return [at];
  return [at, ...Object.keys(v).flatMap((k) => places((v as Record<string, unknown>)[k], [...at, Array.isArray(v) ? Number(k) : k]))];
}

/**
 * Well-formed records with odd content: each is one of `seeds` with one to three of its places
 * dropped or set to an odd value, drawn in a fixed order, so a record that fails does so on every run.
 */
export function oddRecords(seeds: unknown[], cases = 2000): any[] {
  let seed = 12345;
  const draw = (n: number) => Math.floor(((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x80000000) * n);
  return Array.from({ length: cases }, (_, i) => {
    const record = structuredClone(seeds[i % seeds.length]) as Record<string | number, any>;
    for (let k = draw(3); k >= 0; k--) {
      const at = places(record).filter((p) => p.length);
      const path = at[draw(at.length)]!;
      const holder = path.slice(0, -1).reduce((o, key) => o[key], record);
      if (draw(7) === 0) delete holder[path.at(-1)!];
      else holder[path.at(-1)!] = structuredClone(ODD[draw(ODD.length)]);
    }
    return record;
  });
}

/**
 * What every reader of a product's records promises (PROD-8): a well-formed record with odd content
 * never makes it throw. And what it gives for one never stops the product's read (DATA-17): with
 * `family`, each case's events are then read into a store as one of that product's documents, where
 * a document is stored whole or noted and left, and a document after them all is still read.
 * Gives the test's body.
 * @param read reads one record as the adapter would; with `family`, gives its events
 */
export function oddContent(seeds: unknown[], read: (record: any) => unknown, opts: { cases?: number; family?: Family } = {}): () => void {
  return () => {
    const thrown = new Map<string, string>();
    const given: ParsedEvent[][] = [];
    for (const record of oddRecords(seeds, opts.cases)) {
      try {
        given.push(read(record) as ParsedEvent[]);
      } catch (e) {
        const where = String((e as Error).stack).split("\n")[1]?.trim().replace(/.*plugins\/wit\//, "");
        const key = `${(e as Error).name}: ${String((e as Error).message).slice(0, 80)} @ ${where}`;
        if (!thrown.has(key)) thrown.set(key, JSON.stringify(record).slice(0, 300));
      }
    }
    assert.deepEqual([...thrown], [], "each shape that threw, with a record that does it");
    const family = opts.family;
    if (!family) return;
    const doc = (name: string, events: ParsedEvent[]): SnapshotSource => ({ kind: "snapshot", path: `/odd/${name}`, mark: () => "1", read: () => events });
    const fine: ParsedEvent[] = [{ type: "prompt", session: "fine", at: 1, chars: 2, text: "hi" }];
    const product = sourceProduct(family, () => ({ family, sources: () => [...given.map((events, i) => doc(String(i), events)), doc("fine", fine)] }));
    const db = openStore(":memory:");
    ingest(db, { root: "/odd", logDirs: [], home: "/h", products: [product], hookOrder: {} });
    assert.deepEqual(unread(db).filter((u) => u.failed), [], "no record's events fail the product's read whole");
    assert.equal(db.prepare("select count(*) as n from prompts where session = 'fine'").get()!.n, 1, "the document after them all is read");
  };
}
