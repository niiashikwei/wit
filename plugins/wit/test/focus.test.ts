// The focus grammar (ARCH-9): the server's parseFocus and the page's cvFocusOf read every value in the one case
// table (focus-cases.ts) the same way, and the server's typed answer splits a function's path, owner and name.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseFocus, symbolName } from "../src/analyze/focus.ts";
import { cvFocusOf, cvLevelOf, cvParent, cvTrail } from "../web/src/code/view.js";
import { FOCUS_CASES } from "./focus-cases.ts";

// @req ARCH-9
test("parseFocus and the page's cvFocusOf read every case in the shared table as the same focus, or both as none", () => {
  assert.ok(FOCUS_CASES.length >= 25);
  for (const c of FOCUS_CASES) {
    const label = `${JSON.stringify(c.input)}: ${c.why}`;
    assert.equal(cvFocusOf(c.input), c.key, `page ${label}`);
    assert.equal(parseFocus(c.input)?.key ?? null, c.key, `server ${label}`);
  }
});

// @req ARCH-9
test("parseFocus splits a function's path, owner and name, and a file or folder has no function part", () => {
  for (const c of FOCUS_CASES.filter((x) => x.key !== null)) {
    const f = parseFocus(c.input)!;
    const want = c.name === undefined ? { key: c.key, path: c.path, fn: null } : { key: c.key, path: c.path, fn: { owner: c.owner, name: c.name } };
    assert.deepEqual(f, want, `${JSON.stringify(c.input)}: ${c.why}`);
  }
});

// @req ARCH-9
test("symbolName writes a function's name the way parseFocus reads it: a method as Owner.name, a free function bare", () => {
  assert.equal(symbolName(null, "read"), "read");
  assert.equal(symbolName("Reader", "read"), "Reader.read");
  assert.equal(symbolName("Outer.Inner", "read"), "Outer.Inner.read");
  for (const c of FOCUS_CASES.filter((x) => x.name !== undefined)) {
    const f = parseFocus(`${c.path}#${symbolName(c.owner!, c.name!)}`)!;
    assert.deepEqual(f.fn, { owner: c.owner, name: c.name }, `${JSON.stringify(c.input)}: ${c.why}`);
  }
});

// @req ARCH-9 ARCH-23
test("the page splits a function where parseFocus does: its level, its parent (the file) and its breadcrumb's last step (the symbol, Owner.name for a method) follow the server's split, a # in a folder's name included", () => {
  for (const c of FOCUS_CASES.filter((x) => x.key !== null)) {
    const label = `${JSON.stringify(c.input)}: ${c.why}`;
    const fn = c.name !== undefined;
    assert.equal(cvLevelOf(c.key), fn ? "function" : null, `level ${label}`);
    const trail = cvTrail(c.key);
    if (fn) {
      assert.equal(cvParent(c.key), c.path, `parent ${label}`);
      assert.deepEqual(trail.at(-1), { label: symbolName(c.owner!, c.name!), focus: c.key }, `trail ${label}`);
      assert.deepEqual(trail.at(-2)!.focus, c.path, `trail ${label}`);
    } else assert.deepEqual(trail.at(-1)!.focus, c.path, `trail ${label}`);
  }
  assert.equal(cvLevelOf(""), "system");
});
