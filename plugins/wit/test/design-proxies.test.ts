// SOLID L and I as design evidence (ARCH-30): the one join Now and History run over each file's stored read (the
// solid-l and solid-i readers' output), each flag with its family, key, file, line and the sentence that says why.
import assert from "node:assert/strict";
import { test } from "node:test";
import { designFlags, PROXY_FAMILIES } from "../src/analyze/design-proxies.ts";
import { readTypes as lTypes } from "../src/analyze/detectors/solid-l.ts";
import { readTypes as iTypes } from "../src/analyze/detectors/solid-i.ts";

const read = (path: string, text: string) => ({ path, l: lTypes("x.ts", text), i: iTypes("x.ts", text) });

// @req ARCH-30
test("L and I flags from stored reads: each its family, key, file, line and evidence sentence, by file then family; a refusing and an empty override, several stubbed and real members in words", () => {
  const reads = [
    read("src/shapes/square.ts", "export class Square extends Rectangle {\n  setWidth(w: number) {\n    throw new Error('Not implemented');\n  }\n  setHeight(h: number) {}\n}\n"),
    read("src/shapes/rectangle.ts", "export class Rectangle {\n  setWidth(w: number) { this.w = w; }\n  setHeight(h: number) { this.h = h; }\n}\n"),
    read("src/store/store.ts", "export interface Store {\n  get(k: string): string;\n  put(k: string, v: string): void;\n  del(k: string): void;\n  keys(): string[];\n}\n"),
    read("src/store/cache.ts", "export class Cache implements Store {\n  get(k: string) { const v = this.m.get(k); return v ?? ''; }\n  keys() { return [...this.m.keys()].sort(); }\n  put(k: string, v: string) { throw new Error('not implemented'); }\n  del(k: string) {}\n}\n"),
  ];
  assert.deepEqual(designFlags(reads), [
    { family: "solid-l", key: "Square.setWidth", path: "src/shapes/square.ts", line: 2, evidence: "Square.setWidth refuses what its base Rectangle implements" },
    { family: "solid-l", key: "Square.setHeight", path: "src/shapes/square.ts", line: 5, evidence: "Square.setHeight is empty where its base Rectangle implements it" },
    { family: "solid-i", key: "Cache : Store", path: "src/store/cache.ts", line: 1, evidence: "Cache stubs put and del of Store while it implements get and keys" },
  ].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)));
  assert.deepEqual(PROXY_FAMILIES, ["solid-l", "solid-i"]);
});

// @req ARCH-30
test("a read missing either half, a test file's read and no reads give none; three or more names read as a list", () => {
  assert.deepEqual(designFlags([]), []);
  assert.deepEqual(designFlags([{ path: "src/a.ts", l: null, i: null }]), []);
  const port = "export interface P { a(): void; b(): void; c(): void; d(): void }\n";
  const impl = "export class Q implements P {\n  a() { go(); }\n  b() { throw new Error('not implemented'); }\n  c() {}\n  d() {}\n}\n";
  assert.deepEqual(designFlags([read("src/p.ts", port), read("src/q.ts", impl)]).map((f) => f.evidence), ["Q stubs b, c and d of P while it implements a"]);
  assert.deepEqual(designFlags([read("src/p.ts", port), read("test/q.test.ts", impl)]), []);
});
