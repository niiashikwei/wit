// The focus grammar (ARCH-9): what `focus=` names, read on the server the way the page's cvFocusOf
// (web/src/code/view.js) reads it, so a link and wit_codebase agree (one case table, test/focus-cases.ts, runs
// through both). 2.12's grammar: `path` (a file or a folder), `path#name` (a function) and `path#Owner.name` (a
// method); 2.14's (ARCH-36): `api:` and `db:`, and 2.15's `ci:` (ARCH-41), each a root alone or followed by an entity's
// display key (`<METHOD> <resolved path>`; `<namespace>.<table>[.<column>]`; `<file>[#<key>]`). Whether a path is a file or a folder, and a db key a
// table or a column, is the answer's to say, never the value's look. Pure.

/** An entity focus: its root and display key ("" for the root itself). */
                                                                     
/** A focus: `key` as both sides compare it, the file or folder `path`, and for a function its owner and name; an
 *  entity's has path "", no function and its `entity`. */
                                                                                                                           

const MAX = 400;
/** The entity roots' prefixes: a value starting with one names an entity, kept as written. */
const ENTITY = /^(api|db|ci):/;

/**
 * A focus from a value: text of at most 400 characters, no control characters and no `..` part (split at `/` and
 * `#`); an entity's (`api:`, `db:` or `ci:` first) kept as written, a path's with leading `./` and slashes and trailing
 * slashes gone; null when it is none of that (no focus: the system). A function's part is after the first `#` past the last `/` (a folder may be named C#, a JavaScript
 * private method #name); a method's owner is before its last `.` (nested owners keep theirs: Outer.Inner).
 */
export function parseFocus(v         )               {
  if (typeof v !== "string" || v.length > MAX || /[\u0000-\u001f]/.test(v) || v.split(/[/#]/).includes("..")) return null;
  const root = ENTITY.exec(v);
  if (root) return { key: v, path: "", fn: null, entity: { root: root[1]                       , key: v.slice(root[0].length) } };
  const key = v.replace(/^(\.\/)+/, "").replace(/^\/+|\/+$/g, "");
  // A path that would read as an entity once normalised is none: a link reads one way only.
  if (!key || ENTITY.test(key)) return null;
  const hash = key.indexOf("#", key.lastIndexOf("/") + 1);
  if (hash < 0) return { key, path: key, fn: null };
  const sym = key.slice(hash + 1);
  const dot = sym.lastIndexOf(".");
  return { key, path: key.slice(0, hash), fn: dot > 0 ? { owner: sym.slice(0, dot), name: sym.slice(dot + 1) } : { owner: null, name: sym } };
}

/** A function's part of a focus, as parseFocus reads it back: a method as Owner.name (nested owners keep theirs:
 *  Outer.Inner.name), a free function as its bare name. */
export const symbolName = (owner               , name        )         => (owner === null ? name : `${owner}.${name}`);
