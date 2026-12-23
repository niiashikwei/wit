// The focus grammar's one case table (ARCH-9), read by the server's parseFocus (src/analyze/focus.ts) and the page's
// cvFocusOf (web/src/code/view.js) alike: focus.test.ts runs every row through both. 2.12's grammar: `path`,
// `path#name` and `path#Owner.name`. Each row: the value given, the focus both read it as (null: none, the
// system), and what the server makes of it: the path, and for a function its owner and name.

export type FocusCase = { input: unknown; key: string | null; path?: string; owner?: string | null; name?: string; why: string };

const long = (n: number) => `src/${"a".repeat(n - 4)}`;

export const FOCUS_CASES: FocusCase[] = [
  { input: "", key: null, why: "empty is the system" },
  { input: undefined, key: null, why: "not text" },
  { input: 7, key: null, why: "not text" },
  { input: "/", key: null, why: "only slashes" },
  { input: "./", key: null, why: "only ./" },
  { input: "src", key: "src", path: "src", why: "a folder" },
  { input: "src/core/store.ts", key: "src/core/store.ts", path: "src/core/store.ts", why: "a file" },
  { input: "./src/a/", key: "src/a", path: "src/a", why: "a leading ./ and a trailing / go" },
  { input: "././src", key: "src", path: "src", why: "every leading ./ goes" },
  { input: "//src//", key: "src", path: "src", why: "leading and trailing slashes go" },
  { input: " src ", key: " src ", path: " src ", why: "spaces are kept: a path may hold them" },
  { input: "../etc", key: null, why: "a .. part" },
  { input: "src/../etc", key: null, why: "a .. part inside" },
  { input: "src/a.ts#..", key: null, why: "a .. name" },
  { input: "src/..x/a.ts", key: "src/..x/a.ts", path: "src/..x/a.ts", why: "..x is a name, not .." },
  { input: long(400), key: long(400), path: long(400), why: "400 characters is the most" },
  { input: long(401), key: null, why: "401 characters is too long" },
  { input: "src/a\u0000b", key: null, why: "a control character" },
  { input: "src/a\nb", key: null, why: "a line break" },
  { input: "src/a\tb", key: null, why: "a tab" },
  { input: "src/a.ts#", key: "src/a.ts#", path: "src/a.ts", owner: null, name: "", why: "# with an empty name names no function" },
  { input: "src/a.ts#read", key: "src/a.ts#read", path: "src/a.ts", owner: null, name: "read", why: "path#name" },
  { input: "./src/a.ts#read", key: "src/a.ts#read", path: "src/a.ts", owner: null, name: "read", why: "path#name, normalised" },
  { input: "src/a.ts#Reader.read", key: "src/a.ts#Reader.read", path: "src/a.ts", owner: "Reader", name: "read", why: "path#Owner.name" },
  { input: "src/a.ts#Outer.Inner.read", key: "src/a.ts#Outer.Inner.read", path: "src/a.ts", owner: "Outer.Inner", name: "read", why: "a nested owner" },
  { input: "src/a.ts#Reader.", key: "src/a.ts#Reader.", path: "src/a.ts", owner: "Reader", name: "", why: "an owner with an empty name" },
  { input: "src/a.ts#.read", key: "src/a.ts#.read", path: "src/a.ts", owner: null, name: ".read", why: "no owner before the dot" },
  { input: "src/a.js##secret", key: "src/a.js##secret", path: "src/a.js", owner: null, name: "#secret", why: "a JavaScript private method" },
  { input: "src/a.js#A.#secret", key: "src/a.js#A.#secret", path: "src/a.js", owner: "A", name: "#secret", why: "a class's JavaScript private method" },
  { input: "samples/C#/Main.cs#Program.Main", key: "samples/C#/Main.cs#Program.Main", path: "samples/C#/Main.cs", owner: "Program", name: "Main", why: "a # in a folder's name" },
  { input: "src/a.ts#read/", key: "src/a.ts#read", path: "src/a.ts", owner: null, name: "read", why: "a trailing / goes from a function too" },
];
