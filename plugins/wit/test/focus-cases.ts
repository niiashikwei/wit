// The focus grammar's one case table (ARCH-9), read by the server's parseFocus (src/analyze/focus.ts) and the page's
// cvFocusOf (web/src/code/view.js) alike: focus.test.ts runs every row through both. 2.12's grammar: `path`,
// `path#name` and `path#Owner.name`. Each row: the value given, the focus both read it as (null: none, the
// system), and what the server makes of it: the path, and for a function its owner and name. Split by release, each
// prefix landing with the e2e spec that reaches it: 2.14's entity rows (`api:` and `db:`, then the entity's display key,
// ARCH-36: code-history-entities.spec.ts) name the root and key instead of a path.

export type FocusCase = { input: unknown; key: string | null; path?: string; owner?: string | null; name?: string; entity?: { root: "api" | "db" | "ci"; key: string }; why: string };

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
  // 2.14: entities (ARCH-36). `api:` and `db:` then the display key, kept as written: an endpoint's path keeps its slashes.
  { input: "api:", key: "api:", path: "", entity: { root: "api", key: "" }, why: "the API root" },
  { input: "db:", key: "db:", path: "", entity: { root: "db", key: "" }, why: "the data root" },
  { input: "api:GET /users", key: "api:GET /users", path: "", entity: { root: "api", key: "GET /users" }, why: "an endpoint: its method and resolved path" },
  { input: "api:GET /v2/", key: "api:GET /v2/", path: "", entity: { root: "api", key: "GET /v2/" }, why: "an endpoint's trailing / is its own" },
  { input: "api:GET /users/{id}#x", key: "api:GET /users/{id}#x", path: "", entity: { root: "api", key: "GET /users/{id}#x" }, why: "a # in a route is no function" },
  { input: "db:sql:db.users", key: "db:sql:db.users", path: "", entity: { root: "db", key: "sql:db.users" }, why: "a table: its namespace and name" },
  { input: "db:sql:db.users.email", key: "db:sql:db.users.email", path: "", entity: { root: "db", key: "sql:db.users.email" }, why: "a column: its table's key and name" },
  { input: "api:GET /a/../b", key: null, why: "a .. part in an endpoint" },
  { input: "db:sql:db/../x.users", key: null, why: "a .. part in a namespace" },
  { input: "api:GET /a\nb", key: null, why: "a line break in an endpoint" },
  { input: `api:${"a".repeat(396)}`, key: `api:${"a".repeat(396)}`, path: "", entity: { root: "api", key: "a".repeat(396) }, why: "400 characters is the most, its prefix counted" },
  { input: `api:${"a".repeat(397)}`, key: null, why: "401 characters is too long" },
  { input: "./api:GET /x", key: null, why: "a path that would read as an entity once normalised is none" },
  { input: "/db:x", key: null, why: "a leading / doesn't make a path of an entity" },
  { input: "API:GET /x", key: "API:GET /x", path: "API:GET /x", why: "the prefixes are lower case: anything else is a path" },
  // 2.15: Infra (ARCH-41). `ci:` then the file and its entity's key, kept as written: a # names the entity, never a function.
  { input: "ci:", key: "ci:", path: "", entity: { root: "ci", key: "" }, why: "the Infra root" },
  { input: "ci:.github/workflows/ci.yml", key: "ci:.github/workflows/ci.yml", path: "", entity: { root: "ci", key: ".github/workflows/ci.yml" }, why: "an Infra file" },
  { input: "ci:.github/workflows/ci.yml#build", key: "ci:.github/workflows/ci.yml#build", path: "", entity: { root: "ci", key: ".github/workflows/ci.yml#build" }, why: "a CI job: its workflow's path and id" },
  { input: "ci:Dockerfile##1", key: "ci:Dockerfile##1", path: "", entity: { root: "ci", key: "Dockerfile##1" }, why: "a nameless Docker stage by its ordinal" },
  { input: "ci:a/../Dockerfile", key: null, why: "a .. part in an Infra file's path" },
];
