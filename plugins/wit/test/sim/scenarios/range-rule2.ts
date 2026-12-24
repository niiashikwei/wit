/**
 * Default-range rule 2: the last release (v2.11.1 at c14) has only 4 commits after it, so the range
 * is the last release, skipping back past v2.11.0 to the previous minor's last patch: v2.10.1 (c05) →
 * v2.11.1. In it: the lexer/parser cycle, fixed at c07, is back at c12 (reintroduced); fmt changed with
 * no test (c08); the complex parser carried from c00. A cycle after B (c16) is outside it.
 */
import { scenario } from "../scenario-types.ts";
import { DAY, HOUR, NOW } from "../time.ts";
import { branchesFor, branchy, commits, complex, cycle, imports, noTest, release, spec, testAfter, testOf, ts, withTest } from "./code.ts";

const T0 = NOW - 2 * DAY;
const PARSE = (deps: string[]) => imports(deps, branchy("parse", branchesFor(1)));
const SOURCES = { "src/parse/parse.ts": PARSE([]), "src/parse/lex.ts": ts("lex"), "src/fmt/fmt.ts": ts("fmt"), "src/fmt/out.ts": ts("out") };
const lexCycle = () => cycle("k-lex", "src/parse/lex.ts", "src/parse/parse.ts");

export const rangeRule2 = scenario({
  name: "range-rule2",
  steps: commits(19, T0, HOUR, {
    0: { msg: "feat: parser and formatter", files: { ...SOURCES, ...Object.fromEntries(Object.keys(SOURCES).map((p) => [testOf(p), spec(`../${p}`)])) }, introduces: [complex("cx-parse", "src/parse/parse.ts", 1)] },
    2: { tag: release("v2.10.0") },
    3: { msg: "feat: lexer and parser use each other", files: { ...withTest("src/parse/lex.ts", ts("lex", ["./parse.ts"]), 3), ...withTest("src/parse/parse.ts", PARSE(["./lex.ts"]), 3) }, introduces: [lexCycle()] },
    5: { tag: release("v2.10.1") },
    7: { msg: "fix: the lexer stands alone", files: withTest("src/parse/lex.ts", ts("lex", [], 7), 7), removes: ["k-lex"] },
    8: { msg: "fix: format", files: { "src/fmt/fmt.ts": ts("fmt", [], 8) }, events: [noTest("e-c08", "src/fmt/fmt.ts")] },
    10: { tag: release("v2.11.0") },
    12: { msg: "feat: the lexer asks the parser again", files: withTest("src/parse/lex.ts", ts("lex", ["./parse.ts"], 12), 12), introduces: [lexCycle()] },
    14: { tag: release("v2.11.1") },
    16: { msg: "feat: fmt and out use each other", files: { ...withTest("src/fmt/fmt.ts", ts("fmt", ["./out.ts"]), 16), ...withTest("src/fmt/out.ts", ts("out", ["./fmt.ts"]), 16) }, introduces: [cycle("k-late", "src/fmt/fmt.ts", "src/fmt/out.ts")], events: [testAfter("e-c16", "src/fmt/fmt.ts")] },
  }),
  expect: {
    defaultRange: { rule: 2, from: "c05", to: "c14" },
    ranges: [
      { from: "c05", to: "c14", classes: { "k-lex": "reintroduced", "e-c08": "introduced", "cx-parse": "carried" }, blame: { "k-lex": "c12", "e-c08": "c08", "cx-parse": "c00" }, order: [["k-lex"], ["e-c08"], ["cx-parse"]] },
      { from: "c02", to: "c05", classes: { "k-lex": "introduced", "cx-parse": "carried" }, blame: { "k-lex": "c03" } },
    ],
  },
});
