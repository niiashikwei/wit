/**
 * What every SourceAdapter promises, whatever tool it reads. Each adapter's own test calls this
 * with a populated fixture, so a new adapter can be swapped in for any other (Liskov).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { PRODUCT_LABEL, type SourceAdapter } from "../src/collect/products/port.ts";

/**
 * @param make a fixture with activity
 * @param makeEmpty a project with none
 * @param makeJunk for adapters that read documents: a fixture whose documents are junk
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
    test(`${name} contract: a junk document gives no events, and doesn't throw`, () => {
      const sources = makeJunk().sources();
      assert.ok(sources.length > 0, "the junk fixture yields sources");
      for (const s of sources) if (s.kind === "snapshot") assert.deepEqual(s.read(), [], s.path);
    });
  }

  test(`${name} contract: a project with no activity has no sources`, () => {
    assert.deepEqual(makeEmpty().sources(), []);
  });

  test(`${name} contract: names a family`, () => {
    assert.ok(make().family in PRODUCT_LABEL);
  });
}
