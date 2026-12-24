/**
 * What a file or a shell command is, in development terms: source, test, a test run, a write.
 * The one home of these rules, shared by the product adapters (what the agent did), git (what was
 * committed), quality and the practices.
 */

const CODE_EXT = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|py|rb|go|rs|java|kt|kts|scala|cs|fs|vb|php|swift|m|mm|c|cc|cpp|cxx|h|hpp|ex|exs|erl|clj|dart|lua|r|jl|sql|sh|bash|zsh|ps1|vue|svelte|elm|hs|ml|groovy)$/i;

export const isCodeFile = (path        ) => CODE_EXT.test(path);

/** Files a tool writes, not a person or Claude: lockfiles, generated types, snapshots, bundles. */
export const GENERATED = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|Cargo\.lock|Gemfile\.lock|poetry\.lock|uv\.lock|Pipfile\.lock|composer\.lock|go\.sum|Podfile\.lock|pubspec\.lock|mix\.lock|flake\.lock|database\.types\.ts|supabase\.types\.ts)$|(^|\/)(__snapshots__|__generated__|generated|dist|build)\/|\.(min\.(js|css)|map|snap|pb\.go|g\.dart|freezed\.dart)$|_pb2(_grpc)?\.pyi?$|\.(generated|gen)\.\w+$/;
/** Dependencies, build output and bundles, on top of the generated files. */
const EXCLUDED = /(^|\/)(node_modules|vendor|vendors|third[_-]party|bower_components|Pods|\.venv|venv|site-packages|dist|build|out|target|coverage|\.next|\.nuxt|\.git)\/|[.-]min\.(js|css)$|\.bundle\.js$/;
/** A path the code scans leave out unread, in Now and History alike: vendored, built, generated, lockfile or minified by name. */
export const excludedPath = (path        ) => EXCLUDED.test(path) || GENERATED.test(path);

/**
 * Test files by folder and name, in every language: the one rule, shared by git, the pyramid, tasks and guardrails.
 * Every rule here is given a path relative to the project (core/paths.ts relPath), so a folder above the project
 * (a project under ~/code/tests/, a temp folder) never makes its files tests; the product adapters record the
 * paths they edit unclassified for that reason.
 */
const TEST_PATH = [
  /(^|\/)(tests?|__tests__|specs?|e2e|cypress|playwright)\//i,
  /[._-](test|spec)\.[\w]+$/i,
  /\.(e2e|cy|pw|int|integration)\.[cm]?[jt]sx?$/i,
  /(^|\/)test_[^/]+$/i,
  /[a-z0-9]Tests?\.\w+$/,
  /(Test|IT|Spec)\.\w+$/,
];

export const isTestFile = (path        ) => TEST_PATH.some((re) => re.test(path));

/** A test written in code: a test-named code file. Fixtures and data beside the tests (test/fixtures/users.json) are not tests. */
export const isTestCode = (path        ) => isTestFile(path) && isCodeFile(path);

/** Source: code that isn't a test (PRAC-7's denominator, the task linker's and design.ts's). */
export const isSource = (path        ) => isCodeFile(path) && !isTestFile(path);

                                                 

export const editKind = (path        )           => (isTestFile(path) ? "test" : isCodeFile(path) ? "code" : "other");

const TEST_COMMANDS = [
  /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?test(?::[\w-]+)?\b/,
  // A project's whole-gate script runs its tests too (CLAUDE.md often says "run npm run verify").
  /\b(?:npm|pnpm|yarn|bun)\s+run\s+(?:verify|check)\b/,
  /\bnpx\s+(?:jest|vitest|mocha|ava|playwright\s+test)\b/,
  /(?:^|[\s;&|(])(?:jest|vitest|mocha|pytest|rspec|phpunit|ava)(?=\s|$)/,
  /\bpython3?\s+-m\s+(?:pytest|unittest)\b/,
  /\b(?:go|cargo|dotnet|deno|mix)\s+test\b/,
  /\bmvnw?\b[^|;&\n]*\btest\b/,
  /\bgradlew?\b[^|;&\n]*\btest\b/,
  /\bnode\b[^|;&\n]*\s--test\b/,
  /\bbundle\s+exec\s+rspec\b/,
  /\bctest\b/,
];

export const isTestCommand = (command        ) => TEST_COMMANDS.some((re) => re.test(command));

const FAILURE = [
  /\b[1-9]\d*\s+(?:failed|failing|failures?)\b/i,
  /(?:ℹ|#)\s*fail\s+[1-9]/,
  /\bFAILED\b/,
  /(?:^|\n)\s*(?:---\s*)?FAIL\b/,
  /(?:^|\n)\s*✖/,
];

/** Whether a test run's result reports failure: an error exit, or failures in its output. */
export function testRunFailed(output        , isError         )          {
  return isError || FAILURE.some((re) => re.test(output));
}

const PATH = "([^\\s<>|;&'\"]+)";

/** Files a shell command writes: `cat > f`, `tee f`, `sed -i … f`, and Python's `open(p, 'w')` with `p = 'f'`. */
export function writtenByShell(command        )           {
  const found           = [];
  const add = (p                    ) => {
    if (p && !p.startsWith("/dev/") && !found.includes(p)) found.push(p);
  };
  for (const m of command.matchAll(new RegExp(`\\bcat\\s*>>?\\s*${PATH}`, "g"))) add(m[1]);
  for (const m of command.matchAll(new RegExp(`\\btee\\s+(?:-a\\s+)?${PATH}`, "g"))) add(m[1]);
  for (const m of command.matchAll(new RegExp(`\\bsed\\s+-i(?:\\s*''|\\s*""|\\.\\w+)?\\s+(?:-e\\s+)?(?:'[^']*'|"[^"]*")\\s+${PATH}`, "g"))) add(m[1]);
  for (const m of command.matchAll(/open\((\w+)\s*,\s*['"][wa]/g)) {
    const assigned = command.match(new RegExp(`\\b${m[1]}\\s*=\\s*['"]([^'"\\s]+)['"]`));
    add(assigned?.[1]);
  }
  return found;
}

/** Files an `apply_patch` body adds or updates (moved ones under their new name); deleted ones aren't written. */
export function patchedPaths(patch        )           {
  const ops = [...patch.matchAll(/^\*\*\* (Add File|Update File|Move to|Delete File): (.+)$/gm)].map((m) => ({ op: m[1], path: m[2] .trim() }));
  const written = ops.filter((o, i) => o.op === "Add File" || o.op === "Move to" || (o.op === "Update File" && ops[i + 1]?.op !== "Move to"));
  return [...new Set(written.map((o) => o.path))];
}

/** A file's line, as a coverage report gives it. */
                                                                                                           

/** A file fully covered: every line hit, and every branch when branches were measured (the practices' and History's one rule). */
export function fullyCovered(c         )          {
  return c.linesHit >= c.linesTotal && c.branchesHit >= c.branchesTotal;
}
