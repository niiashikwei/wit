// The focus grammar (ARCH-9): the server's parseFocus and the page's cvFocusOf read every value in the one case
// table (focus-cases.ts) the same way, and the server's typed answer splits a function's path, owner and name, or
// names an entity's root and display key (2.14, ARCH-36), which round-trips through a link.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseFocus, symbolName } from "../src/analyze/focus.ts";
import { cvEntityOf, cvFocusOf, cvLevelOf, cvParent, cvTrail } from "../web/src/code/view.js";
import { parseHash, toHash } from "../web/src/nav.js";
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
  for (const c of FOCUS_CASES.filter((x) => x.key !== null && !x.entity)) {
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
  for (const c of FOCUS_CASES.filter((x) => x.key !== null && !x.entity)) {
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

// @req ARCH-36
test("an entity focus (2.14): api: or db: then the display key, kept as written; parseFocus names its root and key, the page's cvEntityOf the same, and a path normalised into one is none", () => {
  const rows = FOCUS_CASES.filter((x) => x.entity);
  assert.ok(rows.length >= 7);
  for (const c of rows) {
    const label = `${JSON.stringify(c.input)}: ${c.why}`;
    assert.deepEqual(parseFocus(c.input), { key: c.key, path: "", fn: null, entity: c.entity }, `server ${label}`);
    assert.deepEqual(cvEntityOf(c.key), c.entity, `page ${label}`);
  }
  for (const c of FOCUS_CASES.filter((x) => x.key !== null && !x.entity)) assert.equal(cvEntityOf(c.key), null, `${JSON.stringify(c.input)} is no entity`);
  assert.equal(cvEntityOf(null), null);
});

// @req ARCH-36
test("every focus round-trips through a link: the page writes it into the hash and reads it back, as the server reads it, an endpoint's spaces, slashes and braces and a table's colons included", () => {
  for (const c of FOCUS_CASES.filter((x) => x.key !== null)) {
    const hash = toHash({ view: "code", focus: c.key });
    const back = parseHash(hash).focus;
    assert.equal(back, c.key, `${JSON.stringify(c.input)}: ${c.why} (${hash})`);
    assert.equal(parseFocus(new URLSearchParams(hash.slice(hash.indexOf("?") + 1)).get("focus"))?.key, c.key);
  }
});

// @req ARCH-36
test("an entity's level and parent on the page: a root's parent is the system and its trail one step; an entity's parent is its root until the answer names a table, and its trail ends at it", () => {
  assert.equal(cvLevelOf("api:"), "module");
  assert.equal(cvLevelOf("db:"), "module");
  assert.equal(cvLevelOf("api:GET /users"), null, "an endpoint's level, like a table's or a column's, is the answer's to say");
  assert.equal(cvParent("api:"), "");
  assert.equal(cvParent("db:"), "");
  assert.equal(cvParent("api:GET /users"), "api:");
  assert.equal(cvParent("db:sql:db.users.email"), "db:");
  assert.deepEqual(cvTrail("api:"), [{ label: "Codebase", focus: "" }, { label: "API", focus: "api:" }]);
  assert.deepEqual(cvTrail("db:sql:db.users"), [{ label: "Codebase", focus: "" }, { label: "Data", focus: "db:" }, { label: "sql:db.users", focus: "db:sql:db.users" }]);
});
