// The actions family (CODE-31): GitHub Actions workflows read through the YAML-subset reader into each
// job by id, its steps by ordinal and its `needs:` edges, pure, linear and never throwing, keeping only
// ids and ordinals: never a `run:` script, an `env:`, `with:` or `secrets:` value, a `uses:` reference
// or a step's display name. The family is held to the detector gate on its sealed corpus
// (test/corpus/actions), whose match keys are `job <id>`, `step <job> <ordinal>` and `needs <job> <job>`.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { accuracyGate, type CorpusExpect, scoreCorpus } from "../build/accuracy.ts";
import { actionsJobs, actionsKeys, workflowJobs } from "../src/analyze/detectors/actions.ts";
import { readYaml } from "../src/analyze/detectors/openapi-yaml.ts";

const jobs = (...l: string[]) => actionsJobs(l.join("\n") + "\n");
const keys = (...l: string[]) => actionsKeys(jobs(...l));

// @req CODE-31
test("a workflow's jobs by id, their steps by ordinal and their needs: edges in string and list forms", () => {
  const text = [
    "name: CI",
    "on: [push, pull_request]",
    "jobs:",
    "  lint:",
    "    runs-on: ubuntu-latest",
    "    steps:",
    "      - uses: actions/checkout@v4",
    "      - id: deps",
    "        run: npm ci",
    "      - run: npm run lint",
    "  test:",
    "    needs: lint",
    "    steps:",
    "      - run: npm test",
    "  build:",
    "    needs: [lint, test]",
    "    steps: [{run: make}, {id: pack, run: make pack}]",
    "  release:",
    "    needs:",
    "      - build",
    "      - 'test'",
    "    runs-on: ubuntu-latest",
  ];
  assert.deepEqual(jobs(...text), [
    { id: "lint", reusable: false, steps: [{ ordinal: 1 }, { ordinal: 2, id: "deps" }, { ordinal: 3 }], needs: [] },
    { id: "test", reusable: false, steps: [{ ordinal: 1 }], needs: ["lint"] },
    { id: "build", reusable: false, steps: [{ ordinal: 1 }, { ordinal: 2, id: "pack" }], needs: ["lint", "test"] },
    { id: "release", reusable: false, steps: [], needs: ["build", "test"] },
  ]);
  assert.deepEqual(keys(...text), [
    "job lint", "step lint 1", "step lint 2", "step lint 3",
    "job test", "step test 1", "needs test lint",
    "job build", "step build 1", "step build 2", "needs build lint", "needs build test",
    "job release", "needs release build", "needs release test",
  ]);
  // Quoted job keys, a job defined after the one that needs it, a flow-style jobs: mapping, CRLF and a BOM.
  assert.deepEqual(keys("on: push", "jobs:", '  "a-b":', "    needs: c_d", "    steps: [{run: x}]", "  'c_d':", "    steps: []"), ["job a-b", "step a-b 1", "needs a-b c_d", "job c_d"]);
  assert.deepEqual(keys("on: push", "jobs: {x: {steps: [{run: a}]}, y: {needs: x}}"), ["job x", "step x 1", "job y", "needs y x"]);
  assert.deepEqual(actionsKeys(actionsJobs("\ufeffon: push\r\njobs:\r\n  w:\r\n    steps:\r\n      - run: a\r\n")), ["job w", "step w 1"]);
});

// @req CODE-31
test("a reusable-workflow job (uses:) has no steps but keeps its needs:, and its with: and secrets: are nothing", () => {
  assert.deepEqual(
    jobs(
      "on: push",
      "jobs:",
      "  prep:",
      "    steps: [{run: a}]",
      "  call:",
      "    needs: prep",
      "    uses: org/repo/.github/workflows/build.yml@v1",
      "    with:",
      "      needs: prep",
      "      steps: 3",
      "    secrets: inherit",
      "    steps:",
      "      - run: ignored",
    ),
    [
      { id: "prep", reusable: false, steps: [{ ordinal: 1 }], needs: [] },
      { id: "call", reusable: true, steps: [], needs: ["prep"] },
    ],
  );
});

// @req CODE-31
test("needs: keeps each edge once, in order, only to a job the workflow defines and never to the job itself", () => {
  assert.deepEqual(
    jobs("on: push", "jobs:", "  a: {}", "  b:", "    needs: [a, a, ghost, b, {a: 1}, [a], '', null]", "  c:", "    needs: ghost", "  d:", "    needs: []", "  e:", "    needs: {a: x}", "  f:", "    needs: 7")
      .map((j) => [j.id, j.needs]),
    [["a", []], ["b", ["a"]], ["c", []], ["d", []], ["e", []], ["f", []]],
  );
});

// @req CODE-31
test("only a job's steps: sequence of mappings are steps, numbered from 1 over its mappings", () => {
  assert.deepEqual(
    jobs("on: push", "jobs:", "  a:", "    steps:", "      - run: one", "      - just text", "      -", "      - [x]", "      - run: two", "  b:", "    steps: {run: x}", "  c:", "    steps: run x", "  d:", "    steps:")
      .map((j) => [j.id, j.steps]),
    [["a", [{ ordinal: 1 }, { ordinal: 2 }]], ["b", []], ["c", []], ["d", []]],
  );
});

// @req CODE-31
test("lookalikes are not jobs, steps or edges: on:, services:, container:, strategy.matrix, defaults.run, with:, env:, outputs:, block scalars, comments and quoted strings", () => {
  const out = keys(
    "on:",
    "  workflow_dispatch:",
    "    inputs:",
    "      deploy: {type: boolean}",
    "  workflow_call:",
    "    outputs:",
    "      publish: {value: '${{ jobs.build.outputs.x }}'}",
    "defaults:",
    "  run:",
    "    shell: bash",
    "env:",
    "  lint: 1",
    "jobs:",
    "  build:",
    "    container:",
    "      image: node:20",
    "    services:",
    "      postgres: {image: postgres}",
    "    strategy:",
    "      matrix:",
    "        job: [unit, e2e]",
    "        include:",
    "          - job: deploy",
    "            needs: build",
    "    defaults:",
    "      run:",
    "        working-directory: app",
    "    outputs:",
    "      lint: x",
    "    env:",
    "      deploy: y",
    "    steps:",
    "      - name: 'needs: [build]'",
    "        run: |",
    "          jobs:",
    "            fake:",
    "              needs: build",
    "      - uses: some/action@v1",
    "        with:",
    "          needs: lint",
    "          steps: 9",
    "  # deploy:",
    "  #   needs: build",
    "  lint:",
    "    if: needs.build.result == 'success'",
    "    steps:",
    "      - run: \"echo needs: [build]\" # needs: build",
  );
  assert.deepEqual(out, ["job build", "step build 1", "step build 2", "job lint", "step lint 1"]);
});

// @req CODE-31
test("only an Actions workflow has jobs: a root mapping with on: and a jobs: mapping, in the file's first document", () => {
  const none: string[][] = [
    // A composite action's runs.steps (an action.yml, not a workflow).
    ["name: Setup", "runs:", "  using: composite", "  steps:", "    - run: npm ci", "      shell: bash"],
    // CircleCI: a jobs: mapping with steps, but no on:.
    ["version: 2.1", "jobs:", "  build:", "    steps: [checkout, {run: make}]", "workflows:", "  main:", "    jobs: [build]"],
    // Azure Pipelines: jobs: is a sequence.
    ["on: push", "jobs:", "  - job: Build", "    steps:", "      - script: make"],
    // GitLab CI: jobs at the root, with needs:.
    ["build:", "  script: [make]", "test:", "  needs: [build]", "  script: [make test]"],
    // A jobs: mapping nested under another key.
    ["on: push", "pipeline:", "  jobs:", "    build:", "      steps: [{run: make}]"],
    ["on: push", "jobs: 4"],
    ["on: push", "jobs:"],
    ["- on: push", "  jobs: {a: {}}"],
    ["just text"],
    [""],
  ];
  for (const l of none) assert.deepEqual(jobs(...l), [], l.join(" | "));
  // A job whose value isn't a mapping is no job; an empty mapping is one.
  assert.deepEqual(keys("on: push", "jobs:", "  a:", "  b: text", "  c: [x]", "  d: {}"), ["job d"]);
  // A later document is not read.
  assert.deepEqual(keys("on: push", "jobs:", "  a: {}", "---", "on: push", "jobs:", "  b: {}"), ["job a"]);
  assert.deepEqual(keys("---", "on: push", "jobs:", "  a: {}"), ["job a"]);
  // workflowJobs reads an already-parsed document.
  assert.deepEqual(workflowJobs(readYaml("on: push\njobs: {a: {steps: [{run: x}]}}\n")), [{ id: "a", reusable: false, steps: [{ ordinal: 1 }], needs: [] }]);
  assert.deepEqual(workflowJobs(null), []);
  assert.deepEqual(workflowJobs("text"), []);
  assert.deepEqual(workflowJobs([]), []);
});

// @req CODE-31
test("poisoned, Unicode and over-long names: a job or step id is GitHub's (a letter or _, then letters, digits, - and _, at most 100), prototype keys are text, and nothing throws", () => {
  const long = `j${"x".repeat(99)}`;
  const out = jobs(
    "on: push",
    "jobs:",
    "  __proto__:",
    "    steps: [{id: constructor, run: a}]",
    "  constructor:",
    "    needs: [__proto__, toString, hasOwnProperty]",
    `  ${long}:`,
    "    needs: __proto__",
    `  ${long}y:`,
    "    steps: [{run: a}]",
    "  部署:",
    "    steps: [{run: a}]",
    '  "build\\u202e":',
    "    steps: [{run: a}]",
    '  "nul\\0":',
    "    steps: [{run: a}]",
    "  1build:",
    "    steps: [{run: a}]",
    "  'has space':",
    "    steps: [{run: a}]",
    "  -dash:",
    "    steps: [{run: a}]",
    "  ok:",
    "    needs: [部署, 1build, has space]",
    "    steps:",
    "      - id: 步骤",
    "      - id: \"x\\u200by\"",
    `      - id: s${"x".repeat(100)}`,
    "      - id: [a]",
    "      - id: _fine-1",
  );
  assert.deepEqual(out, [
    { id: "__proto__", reusable: false, steps: [{ ordinal: 1, id: "constructor" }], needs: [] },
    { id: "constructor", reusable: false, steps: [], needs: ["__proto__"] },
    { id: long, reusable: false, steps: [], needs: ["__proto__"] },
    { id: "ok", reusable: false, steps: [{ ordinal: 1 }, { ordinal: 2 }, { ordinal: 3 }, { ordinal: 4 }, { ordinal: 5, id: "_fine-1" }], needs: [] },
  ]);
  assert.equal(({} as Record<string, unknown>).steps, undefined);
  assert.equal(Object.getPrototypeOf({}), Object.prototype);

  // Random damage to a real workflow, and random bytes: the reader always answers.
  const workflow = readFileSync(join(import.meta.dirname, "corpus", "actions", "fixtures", "github-actions", "monorepo.yml"), "utf8");
  let seed = 11;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  const alphabet = " \n\t-:#'\"{}[],|>&*!?%\\\r\u00e9\ud83d\u202e";
  for (let n = 0; n < 300; n++) {
    const at = Math.floor(rnd() * workflow.length);
    const cut = workflow.slice(at, at + Math.floor(rnd() * 600));
    const noise = Array.from({ length: 60 }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join("");
    for (const text of [cut, noise, cut + noise, noise + cut, `on: push\njobs:\n${cut}`, workflow.slice(0, at) + noise + workflow.slice(at)]) actionsKeys(actionsJobs(text));
  }
});

// @req CODE-31
test("a planted secret is never returned: workflow, job and step env:, with: inputs, a run: script, a secrets: mapping to a reusable workflow, and uses: and run: URLs with userinfo", () => {
  const secret = "ghp_PlantedSecret0123456789abcdefABCDEF";
  const text = [
    "name: Secret places",
    "on: push",
    "env:",
    `  TOKEN: ${secret}`,
    "jobs:",
    "  build:",
    "    env:",
    `      API_KEY: "${secret}"`,
    "    steps:",
    `      - uses: docker://deploy:${secret}@registry.example.com/tool:1`,
    "        with:",
    `          token: '${secret}'`,
    "        env:",
    `          STEP_KEY: ${secret}`,
    "      - run: |",
    `          curl -H "Authorization: Bearer ${secret}" https://example.com`,
    `          git clone https://user:${secret}@github.com/org/repo.git`,
    `      - run: echo ${secret}`,
    "  deploy:",
    "    needs: build",
    `    uses: https://ci:${secret}@example.com/org/repo/.github/workflows/deploy.yml@main`,
    "    with:",
    `      key: ${secret}`,
    "    secrets:",
    `      DEPLOY_TOKEN: ${secret}`,
  ].join("\n");
  const result = actionsJobs(text);
  assert.deepEqual(actionsKeys(result), ["job build", "step build 1", "step build 2", "step build 3", "job deploy", "needs deploy build"]);
  const out = JSON.stringify(result) + JSON.stringify(actionsKeys(result));
  for (const s of [secret, btoa(secret), "PlantedSecret"]) assert.ok(!out.includes(s), s);
});

// @req CODE-31
test("linear work: doubling the input at most doubles the reader's steps, pathological inputs included", () => {
  const units: ((k: number) => string)[] = [
    (k) => "on: push\njobs:\n" + Array.from({ length: 10 * k }, (_, i) => `  j${i}:\n    needs: [${i ? `j${i - 1}` : ""}]\n    steps:\n      - run: a\n      - run: b\n`).join(""),
    (k) => "on: push\njobs:\n  a:\n    steps:\n" + "      - run: x\n".repeat(50 * k),
    (k) => "on: push\njobs:\n  a: {}\n  b:\n    needs: [" + "a, ".repeat(100 * k) + "a]\n",
    (k) => "on: push\njobs:\n  b:\n    needs:\n" + "      - ghost\n".repeat(50 * k),
    (k) => "on: push\njobs:\n" + Array.from({ length: 20 * k }, (_, i) => `  j${i}: {needs: [${Array.from({ length: 5 }, (_, d) => `j${Math.max(0, i - d - 1)}`).join(", ")}]}\n`).join(""),
    (k) => "on: push\njobs:\n  a:\n    steps: [" + "{run: x}, ".repeat(60 * k) + "]\n",
    (k) => "on: push\njobs:\n  a:\n    steps:\n      - run: |\n" + "          jobs: {x: {needs: a}}\n".repeat(40 * k),
    (k) => "on: push\njobs:\n" + "- ".repeat(200 * k) + "x\n",
    (k) => "on: push\njobs: " + "{[".repeat(100 * k),
  ];
  for (const make of units) {
    const w = (text: string) => {
      const work = { n: 0 };
      actionsJobs(text, work);
      return work.n;
    };
    const w1 = w(make(20));
    const w2 = w(make(40));
    assert.ok(w1 > 0, make(1).slice(0, 40));
    assert.ok(w2 <= 2.2 * w1, `${w1} -> ${w2} for ${make(1).slice(0, 40)}`);
    assert.ok(w2 <= 8 * make(40).length, `${w2} steps for ${make(40).length} characters`);
  }
});

// ---- the held-out gate ----------------------------------------------------------------------------

// @req CODE-31
test("the sealed actions corpus passes the detector gate", () => {
  const dir = join(import.meta.dirname, "corpus", "actions");
  const expect = JSON.parse(readFileSync(join(dir, "expect.json"), "utf8")) as CorpusExpect;
  const found: Record<string, string[]> = {};
  const walk = (rel: string): void => {
    for (const name of readdirSync(join(dir, rel))) {
      const path = `${rel}/${name}`;
      if (statSync(join(dir, path)).isDirectory()) walk(path);
      else found[path] = actionsKeys(actionsJobs(readFileSync(join(dir, path), "utf8")));
    }
  };
  walk("fixtures");
  const score = scoreCorpus(expect, found);
  const gate = accuracyGate(score, expect.gate);
  const report = `TP ${score.tp} of ${score.positives}, FP ${score.fp}; recall lower ${gate.recall.lower?.toFixed(3)}, precision lower ${gate.precision.lower?.toFixed(3)}; missed ${JSON.stringify(score.missed)}; extra ${JSON.stringify(score.extra)}`;
  console.log(`actions gate: ${report}`);
  assert.ok(gate.pass, `${gate.reasons.join("; ")}: ${report}`);
});
