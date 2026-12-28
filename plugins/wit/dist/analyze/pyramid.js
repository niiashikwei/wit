/**
 * The project's testing pyramid: every test, found in the source (so it shows before any test
 * run) and joined with the latest JUnit results, sorted into unit, integration and end-to-end
 * layers, and grouped by layer → module → file → class → test, or by feature. Each group carries
 * its test count, results, time and the coverage of the code its tests target.
 */
import {              readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
                                                
import { isTestFile } from "../core/code.js";
import { matches,                } from "../core/config.js";
import { SKIP } from "../collect/testreports.js";

export const LAYERS = ["unit", "integration", "e2e"]         ;
                                            

                            
                                                                                                                 
                
               
                       
               
               
                 
 

                
               
                 
 
/** How each language writes a test and a group of tests. Group 1 is the name. */
const LANGS                       = {
  py: { test: /^\s*(?:async\s+)?def\s+(test\w*)\s*\(/, suite: /^class\s+(\w+)/ },
  js: { test: /^\s*(?:it|test)(?:\.(?:only|concurrent|skip|todo|each\([^)]*\)))?\s*\(\s*(["'`])(.*?)\1/, suite: /^\s*describe(?:\.\w+)?\s*\(\s*(["'`])(.*?)\1/ },
  go: { test: /^func\s+(Test\w+)\s*\(/ },
  java: { test: /@(?:Test|ParameterizedTest|RepeatedTest)\b/, suite: /\bclass\s+(\w+)/ },
  rb: { test: /^\s*(?:it|scenario|specify)\s+(["'])(.*?)\1/, suite: /^\s*(?:describe|context)\s+["']?([^"'\s]+)/ },
  rs: { test: /#\[(?:tokio::)?test\]/ },
  cs: { test: /\[(?:Test|Fact|Theory|TestMethod)\]/, suite: /\bclass\s+(\w+)/ },
};
const LANG_OF                         = {
  ".py": "py", ".js": "js", ".jsx": "js", ".ts": "js", ".tsx": "js", ".mjs": "js", ".cjs": "js", ".mts": "js", ".cts": "js",
  ".go": "go", ".java": "java", ".kt": "java", ".scala": "java", ".rb": "rb", ".rs": "rs", ".cs": "cs",
};

/** The tests one file defines, with the requirement IDs or tags written just above each. */
export function findTests(file        , text        )              {
  const lang = LANGS[LANG_OF[extname(file)] ?? ""];
  if (!lang) return [];
  const out              = [];
  const lines = text.split("\n");
  let suite                = null;
  let pending = false;
  for (const [i, line] of lines.entries()) {
    const s = lang.suite?.exec(line);
    if (s) suite = s[2] ?? s[1] ;
    const m = lang.test.exec(line);
    if (!m) continue;
    let name = m[2] ?? m[1];
    if (!name) {
      // Attribute-style tests (Java @Test, Rust #[test], C# [Fact]): the next function's name.
      pending = true;
      for (let j = i + 1; j < Math.min(lines.length, i + 6) && pending; j++) {
        const fn = lines[j] .match(/\b(?:fn|void|def|public|private|async\s+Task|Task)\s+(?:\w+\s+)*?(\w+)\s*\(/);
        if (fn) ((name = fn[1] ), (pending = false));
      }
      if (!name) continue;
    }
    out.push({ file, suite, name, line: i + 1, tags: tagsAbove(lines, i) });
  }
  return out;
}

/** Requirement IDs (R12, HOOK-3) or @tags in the lines just above a test: `// @req R23`, `@req("R1")`. */
function tagsAbove(lines          , i        )           {
  const tags = new Set        ();
  for (let j = i - 1; j >= Math.max(0, i - 3); j--) {
    const l = lines[j] ;
    if (!/@req|@tag|@feature|@pytest\.mark/.test(l)) break;
    for (const m of l.matchAll(/\b(?:R\d{1,4}|[A-Z]{2,6}-\d{1,4})\b/g)) tags.add(m[0]);
    for (const m of l.matchAll(/@(?:feature|tag)\(?\s*["']?([\w-]+)/g)) tags.add(m[1] );
  }
  return [...tags];
}

/** Every test file under the project, skipping dependencies, build output and worktrees. */
export function testFiles(root        , max = 5000)           {
  const out           = [];
  const walk = (rel        , depth        ) => {
    if (out.length >= max || depth > 12) return;
    let entries                     ;
    try {
      entries = new Map(readdirSync(join(root, rel), { withFileTypes: true }).map((e) => [e.name, e]));
    } catch {
      return;
    }
    for (const n of [...entries.keys()].sort()) {
      const e = entries.get(n) ;
      if (SKIP.has(n) || n === "dist" || n === "build" || n === "target" || n === "coverage" || (n.startsWith(".") && n !== ".github")) continue;
      const p = rel ? `${rel}/${n}` : n;
      // The listing says what each entry is, so a big tree costs no stat a file; a link is stat'ed to follow it to what it names.
      let st                             = e;
      if (e.isSymbolicLink()) {
        try {
          st = statSync(join(root, p));
        } catch {
          continue;
        }
      }
      if (st.isDirectory()) walk(p, depth + 1);
      // What a test file is has one home (core/code.ts); here, only those in a language read for tests.
      else if (isTestFile(p) && LANG_OF[extname(n)]) out.push(p);
    }
  };
  walk("", 0);
  return out;
}

/** What the classifier says about a test. `contract` is a kind of its own; the pyramid folds it into integration. */
                                      
                                 
              
                                                                                                                                              
               
                     
                   
 
                                  
                                    
                             
                                                                                                                 
                                                    
 

const CONFIG_C = 0.9, MARKER_C = 0.9, IMPORT_C = 0.85, PATH_C = 0.6, IO_C = 0.4, DURATION_C = 0.35, DEFAULT_C = 0.3;
/** Only the start of a file is read: markers and imports sit at the top, and a test text can be huge. */
const TEXT_LIMIT = 200_000;

const markerLayer = (word        )              => {
  const w = word.toLowerCase();
  return w === "unit" ? "unit" : /^(integration|component)$/.test(w) ? "integration" : /^(e2e|end[-_]to[-_]end|acceptance)$/.test(w) ? "e2e" : /^(contract|pact)$/.test(w) ? "contract" : null;
};

/** Rule 1b: pytest markers, JUnit @Tag/@Category and Go build tags. (Jest and Vitest project names live in config, so they are reached through `layers`.) */
function markerOf(text        )                                         {
  const tries                     = [
    [/@pytest\.mark\.(\w+)/g, "pytest"],
    [/@Tag\(\s*"([\w-]+)"/g, "junit"],
    [/@Category\(\s*(\w+?)(?:Tests?)?\.class/g, "junit"],
    [/^\s*\/\/\s*(?:go:build|\+build)\s+(.*)$/gm, "go-build-tag"],
  ];
  for (const [re, family] of tries)
    for (const m of text.matchAll(re)) {
      for (const word of m[1] .split(/[\s,|&()!]+/)) {
        const layer = markerLayer(word);
        if (layer) return { layer, family };
      }
    }
  return null;
}

const E2E_IMPORT = /^\s*(?:import|from|using|use)\b.*?(playwright|cypress|selenium|webdriver|puppeteer|detox|testcafe)|require\(\s*['"][^'"]*?(playwright|cypress|selenium|webdriver|puppeteer|detox|testcafe)|<reference\s+types="(cypress)"/im;
const PACT_IMPORT = /^\s*(?:import|from|using|use)\b.*?\bpact|require\(\s*['"][^'"]*pact|\bau\.com\.dius/im;
const DB_CLIENT = /\b(?:psycopg2?|asyncpg|pymysql|mysql\.connector|sqlalchemy|pymongo|mongoose|mongodb|mysql2|ioredis|redis|typeorm|sequelize|knex|prisma|gorm|jdbc|database\/sql)\b|from ['"]pg['"]|require\(['"]pg['"]\)/i;
const TEST_DB = /test_?db|test_database|TEST_DATABASE|DATABASE_URL|(?:postgres|postgresql|mysql|mongodb|redis):\/\/|jdbc:|localhost:\d+|127\.0\.0\.1/i;

/** Rule 2: what the file imports says what it drives. Browser drivers beat contract tooling, which beats server and container tooling. */
function importOf(text        )                                       {
  const e = E2E_IMPORT.exec(text);
  if (e) return { layer: "e2e", rule: `import:${(e[1] ?? e[2] ?? e[3] ).toLowerCase()}` };
  if (PACT_IMPORT.test(text)) return { layer: "contract", rule: "import:pact" };
  const i = /testcontainers|supertest/i.exec(text);
  if (i) return { layer: "integration", rule: `import:${i[0].toLowerCase()}` };
  // httptest is only a signal when it stands up a server; NewRecorder drives a handler in-process.
  if (/httptest\.New(?:TLS|Unstarted)?Server/.test(text)) return { layer: "integration", rule: "import:httptest-server" };
  if (DB_CLIENT.test(text) && TEST_DB.test(text)) return { layer: "integration", rule: "import:db-client" };
  return null;
}

const MOCKS = /\b(?:jest\.mock|vi\.mock|jest\.fn|vi\.fn|jest\.spyOn|vi\.spyOn|sinon|nock|msw|MagicMock|mock\.patch|unittest\.mock|monkeypatch|mockito|gomock|testify\/mock|Mockito|WireMock)\b|@(?:patch|Mock|MockBean)\b/;
const IO_KINDS                     = [
  ["network", /\bfetch\(|\baxios\b|\brequests\.(?:get|post|put|delete|request)\(|\burllib\b|\bhttp\.(?:Get|Post|NewRequest)\(|\bHttpClient\b|\bhttpx\./],
  ["db", /\bsqlite3\.connect\(|\bnew (?:Pool|Client)\(|\bcreateConnection\(|\bDriverManager\.getConnection\(|\bsql\.Open\(|\bcursor\.execute\(/],
  ["subprocess", /\bchild_process\b|\bsubprocess\.|\bexec\.Command\(|\bProcessBuilder\b|\bRuntime\.getRuntime\(\)\.exec/],
];

/**
 * Rule 4: conservative. A test that reaches the network, a database or a subprocess with nothing
 * mocked is integration-leaning; filesystem use alone says nothing (unit tests write temp files),
 * and any mock library in the file switches the rule off.
 */
function ioOf(text        )                {
  if (MOCKS.test(text)) return null;
  const kinds = IO_KINDS.filter(([, re]) => re.test(text)).map(([k]) => k);
  return kinds.length ? kinds.join("+") : null;
}

/** Rule 3: folder and file-name conventions. Go's external `_test` package is deliberately not one. */
function pathOf(file        )                                       {
  if (/(^|\/)(e2e|end-to-end|cypress|playwright|acceptance|ui-tests?|features|journeys)\//i.test(file) || /\.(e2e|cy|pw)\.[cm]?[jt]sx?$/.test(file) || /[._-]e2e[._-]/.test(basename(file)))
    return { layer: "e2e", rule: "path:e2e" };
  // Rust: unit tests live beside the code (src/); files in a crate's tests/ folder are integration tests.
  if (/(^|\/)(integration|integration-tests?|it|functional|api-tests?)\//i.test(file) || /\.(int|integration)\.[^.]+$|_integration_test\.|_it\.[^.]+$|[a-z]IT\.(java|kt|scala|cs|groovy)$/.test(file) || /(^|\/)tests\/[^/]+\.rs$/.test(file))
    return { layer: "integration", rule: "path:integration" };
  if (/(^|\/)contract\//i.test(file) || /\.contract\.[^.]+$/.test(file)) return { layer: "contract", rule: "path:contract" };
  if (/(^|\/)unit\//i.test(file)) return { layer: "unit", rule: "path:unit" };
  return null;
}

/**
 * Which layer a test belongs to, and why. Pure: the text is passed in, nothing is read, nothing
 * throws. First match wins: (1) the project's layer globs, then markers (0.9); (2) framework
 * imports (0.85); (3) path and name conventions (0.6); (4) I/O without mocks (0.4); (5) run time,
 * a tie-breaker (0.35); (6) unit, assumed (0.3).
 */
export function classifyTest(file                                 , ctx                 )                 {
  try {
    const path = String(file.path);
    const layers = ctx.layers ?? {};
    const hit = (layer      , rule        , confidence        )                 => ({ layer, rule, confidence, assumed: false });
    for (const l of [...LAYERS, "contract"]         ) if (layers[l] && matches(path, layers[l] )) return hit(l, `config:${l}`, CONFIG_C);
    for (const [name, globs] of Object.entries(layers)) if (!LAYERS.includes(name         ) && name !== "contract" && matches(path, globs)) return hit("integration", `config:${name}`, CONFIG_C);
    // Binary or non-text content carries no signal; very long text is read from the top only.
    const text = typeof file.text === "string" && !file.text.includes("\0") ? file.text.slice(0, TEXT_LIMIT) : "";
    const marker = markerOf(text);
    if (marker) return hit(marker.layer, `marker:${marker.family}`, MARKER_C);
    const imp = importOf(text);
    if (imp) return hit(imp.layer, imp.rule, IMPORT_C);
    const byPath = pathOf(path);
    if (byPath) return hit(byPath.layer, byPath.rule, PATH_C);
    const io = ioOf(text);
    if (io) return hit("integration", `io:${io}`, IO_C);
    const ms = ctx.durationMs;
    if (typeof ms === "number" && ms >= 0) {
      if (ms < (ctx.thresholds?.fastMs ?? 100)) return hit("unit", "duration:fast", DURATION_C);
      if (ms > (ctx.thresholds?.slowMs ?? 5000)) return hit("integration", "duration:slow", DURATION_C);
    }
  } catch {
    /* a classifier must not break the pyramid: fall through to the default */
  }
  return { layer: "unit", rule: "default", confidence: DEFAULT_C, assumed: true };
}

/** Which layer a test file belongs to by its path alone: the project's globs, then conventions. Contract folds into integration. */
export function layerOf(file        , cfg                           )        {
  const k = classifyTest({ path: file }, { layers: cfg.layers }).layer;
  return k === "contract" ? "integration" : k;
}

/** The source file a test file is about, by name: test_foo.py → foo.py, foo.test.ts → foo.ts. */
export function subjectOf(file        )         {
  const b = basename(file)
    .replace(/^test_/, "")
    .replace(/_(test|spec)(\.\w+)$/, "$2")
    .replace(/\.(test|spec|e2e|cy|pw|int|integration)(\.[cm]?[jt]sx?)$/, "$2")
    .replace(/(Test|Tests|IT|Spec)(\.\w+)$/, "$2");
  return b;
}

/** Feature sections from a requirements file: `## Heading` above `| TUNE-5 | … |` rows. */
export function requirementSections(root        )                      {
  const out = new Map                ();
  for (const f of ["REQUIREMENTS.md", "docs/REQUIREMENTS.md", "docs/requirements.md", "requirements.md"]) {
    let text        ;
    try {
      text = readFileSync(join(root, f), "utf8");
    } catch {
      continue;
    }
    let section = "";
    for (const line of text.split("\n")) {
      const h = line.match(/^#{2,3}\s+(.+)$/);
      if (h) section = h[1] .trim();
      const r = line.match(/^\|\s*(R\d+|[A-Z]{2,6}-\d+)\s*\|/);
      if (r && section) out.set(r[1] , section);
    }
    break;
  }
  return out;
}

                                         
             
                                                                                        
               
                                                                                                   
             
               
                     
                   
                 
                     
                                                 
                            
                 
 

               
             
             
             
             
 
const covOf = (c            ) =>
  c && c.lt ? { lines: c.lh / c.lt, branches: c.bt ? c.bh / c.bt : null, linesTotal: c.lt, linesHit: c.lh, branchesTotal: c.bt, branchesHit: c.bh } : null;
const add = (a     , b     ) => ((a.lt += b.lt), (a.lh += b.lh), (a.bt += b.bt), (a.bh += b.bh), a);

/** The latest coverage per file, from each report path's newest version (an untagged report, else the layer that hits most lines), and each layer's own totals. */
export function latestCoverage(db              ) {
  const rows = db
    .prepare(
      `select c.file, c.lines_total as lt, c.lines_hit as lh, c.branches_total as bt, c.branches_hit as bh, c.layer
         from coverage_files c join test_reports r on c.report = r.path || '@' || substr(r.hash, 1, 12)
        where r.at = (select max(r2.at) from test_reports r2 where r2.path = r.path)`,
    )
    .all()                                                               ;
  const all = new Map             ();
  const layered = new Map             ();
  const byLayer = new Map             ();
  for (const r of rows) {
    const cov = { lt: r.lt, lh: r.lh, bt: r.bt, bh: r.bh };
    if (r.layer) {
      add(byLayer.get(r.layer) ?? byLayer.set(r.layer, { lt: 0, lh: 0, bt: 0, bh: 0 }).get(r.layer) , r);
      // Per file, the layer that hits most of its lines: the layers together hit at least that many.
      const f = layered.get(r.file);
      if (!f || r.lh > f.lh) layered.set(r.file, cov);
      continue;
    }
    const f = all.get(r.file);
    // Two reports for one file (say lcov and json from the same run): keep the fuller one.
    if (!f || r.lt > f.lt) all.set(r.file, cov);
  }
  // A file only layer-tagged reports cover still has its coverage; an untagged report for it wins.
  for (const [file, cov] of layered) if (!all.has(file)) all.set(file, cov);
  return { files: all, byLayer };
}

/** The layer fields of a test: the classifier's verdict, with contract shown in the integration layer. */
function classified(path        , text                    , cfg                           , durationMs               ) {
  const c = classifyTest({ path, text }, { layers: cfg.layers, durationMs });
  return { layer: (c.layer === "contract" ? "integration" : c.layer)         , kind: c.layer, rule: c.rule, confidence: c.confidence, assumed: c.assumed };
}

/** All tests, joined with their latest results and with flakiness over recent runs. */
export function allTests(db              , root        , cfg           , found             )         {
  const sections = requirementSections(root);
  const results = db
    .prepare(
      `select t.id, t.name, t.suite, t.file, t.status, t.duration_ms, t.at, coalesce(t.sha, rc.mapped_sha) as sha from test_cases t
        left join report_commits rc on rc.report = t.report
        where t.at >= (select coalesce(max(at), 0) - 30 * 86400000 from test_cases) order by t.at`,
    )
    .all()                                                                                                                                                         ;
  const latest = new Map                                  ();
  const keyOf = (name        ) => name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  for (const r of results) latest.set(keyOf(r.name), r);
  const flakyKeys = flakyTests(results.map((r) => ({ key: keyOf(r.name), sha: r.sha, status: r.status })));
  const used = new Set        ();
  const featuresOf = (file        , tags          ) => {
    const f = Object.entries(cfg.features).filter(([, g]) => matches(file, g)).map(([n]) => n);
    if (f.length) return f;
    const fromTags = [...new Set(tags.map((t) => sections.get(t) ?? t))];
    return fromTags.length ? fromTags : [moduleOf(file)];
  };
  const tests         = found.map((t) => {
    const k = keyOf(t.name);
    const r = latest.get(k);
    if (r) used.add(k);
    return {
      ...t,
      id: `${t.file}::${t.suite ? `${t.suite}::` : ""}${t.name}`,
      ...classified(t.file, t.text, cfg, r?.duration_ms ?? null),
      module: moduleOf(t.file),
      features: featuresOf(t.file, t.tags),
      status: (r?.status                  ) ?? null,
      durationMs: r?.duration_ms ?? null,
      flaky: flakyKeys.has(k),
    };
  });
  // Results with no test found in the source (a language without a pattern, a generated test).
  for (const [k, r] of latest) {
    if (used.has(k)) continue;
    const file = r.file ?? (r.suite ? r.suite.replace(/\./g, "/") : "(unknown)");
    tests.push({
      file, suite: r.suite, name: r.name, line: 0, tags: [], id: r.id,
      ...classified(file, undefined, cfg, r.duration_ms), module: moduleOf(file), features: featuresOf(file, []),
      status: r.status                  , durationMs: r.duration_ms, flaky: flakyKeys.has(k),
    });
  }
  return tests;
}

/**
 * Which tests are flaky: one that both passed and failed on the same commit and working tree, where
 * that is known (a late report counts at the commit it maps to by time); results without a commit fall
 * back to having had more than one outcome. Skips don't count.
 */
export function flakyTests(results                                                       )              {
  const outcomes = new Map                     ();
  for (const r of results) {
    if (r.status === "skipped") continue;
    const k = `${r.key}\u0000${r.sha ?? ""}`;
    (outcomes.get(k) ?? outcomes.set(k, new Set()).get(k) ).add(r.status);
  }
  const out = new Set        ();
  for (const [k, s] of outcomes) if (s.size > 1) out.add(k.slice(0, k.indexOf("\u0000")));
  return out;
}

/** A test's module: its folder, or the project's top when it sits at the root. */
export const moduleOf = (file        ) => (dirname(file) === "." ? "(root)" : dirname(file));

                       
              
                
                
                
                 
                 
                  
                 
                
                     
                                     
                                                                    
                                                                                                                                                    
                        
                               
                                
                    
                                                                                                                                                                                                                 
 

/** Levels small enough that tests map to the code they target by name. */
const TARGETED = new Set(["module", "file", "suite"]);
const LEVELS = { layer: ["layer", "module", "file", "suite", "test"], feature: ["feature", "file", "suite", "test"] }         ;
                                           

/**
 * One node of the pyramid with its children one level down: the whole pyramid at `path` [], a
 * layer at ["unit"], a module at ["unit", "src/api"], and so on to single tests.
 */
export function pyramidNode(tests        , cov                                   , grouping          , path          ) {
  const levels = LEVELS[grouping];
  const shares = layerShares(tests, cov);
  const keyAt = (t      , level        )           =>
    level === "layer" ? [t.layer] : level === "module" ? [t.module] : level === "file" ? [t.file] : level === "suite" ? [t.suite ?? "(no class)"] : level === "feature" ? t.features : [t.id];
  let scope = tests;
  for (const [i, seg] of path.entries()) scope = scope.filter((t) => keyAt(t, levels[i] ).includes(seg));
  // The code a set of tests targets, by name; files with no match leave the set to "all code".
  const subjects = new Map                  ();
  for (const f of cov.files.keys()) (subjects.get(basename(f)) ?? subjects.set(basename(f), []).get(basename(f)) ).push(f);
  // Coverage for a group: its layer's own report when there is one; for a module, file or class,
  // the code its tests target by name; for the whole suite, a layer or a feature, all the code.
  const coverage = (ts        , layer               , level        )                                           => {
    if (!ts.length || level === "test") return { coverage: null, coverageScope: null };
    if (layer && cov.byLayer.has(layer)) return { coverage: covOf(cov.byLayer.get(layer) ), coverageScope: "layer report" };
    const files = new Set        ();
    for (const file of TARGETED.has(level) ? new Set(ts.map((t) => t.file)) : []) {
      const cands = subjects.get(subjectOf(file)) ?? [];
      // Prefer a candidate in a matching folder (tests/api/test_x.py → src/api/x.py).
      const parts = dirname(file).split("/");
      const best = [...cands].sort((a, b) => score(b, parts) - score(a, parts) || a.length - b.length || a.localeCompare(b))[0];
      if (best) files.add(best);
    }
    if (files.size) return { coverage: covOf([...files].reduce((s, f) => add(s, cov.files.get(f) ), { lt: 0, lh: 0, bt: 0, bh: 0 })), coverageScope: "tested code" };
    // A module, file or class whose tests match no source file by name: no honest number to show.
    if (TARGETED.has(level) || !cov.files.size) return { coverage: null, coverageScope: null };
    return { coverage: covOf([...cov.files.values()].reduce((s, c) => add(s, c), { lt: 0, lh: 0, bt: 0, bh: 0 })), coverageScope: "all code" };
  };
  const summarise = (key        , label        , level        , ts        , layer               )       => ({
    key,
    label,
    level,
    tests: ts.length,
    passed: ts.filter((t) => t.status === "passed").length,
    failed: ts.filter((t) => t.status === "failed").length,
    skipped: ts.filter((t) => t.status === "skipped").length,
    notRun: ts.filter((t) => t.status == null).length,
    flaky: ts.filter((t) => t.flaky).length,
    durationMs: Math.round(ts.reduce((s, t) => s + (t.durationMs ?? 0), 0)),
    ...coverage(ts, layer, level),
  });
  const depth = path.length;
  const layer = grouping === "layer" ? (path[0] ?? null) : null;
  const self = summarise(path.at(-1) ?? "", path.at(-1) ?? "All tests", depth ? levels[depth - 1]  : "pyramid", scope, layer);
  const childLevel = levels[depth];
  if (childLevel) {
    const groups = new Map                ();
    for (const t of scope) for (const k of keyAt(t, childLevel)) (groups.get(k) ?? groups.set(k, []).get(k) ).push(t);
    if (childLevel === "layer") for (const l of LAYERS) if (!groups.has(l)) groups.set(l, []);
    self.children = [...groups]
      .map(([k, ts]) => {
        const n = summarise(k, childLevel === "test" ? ts[0] .name : k, childLevel, ts, childLevel === "layer" ? k : layer);
        if (childLevel === "test") {
          const t = ts[0] ;
          n.leaf = { file: t.file, line: t.line, suite: t.suite, status: t.status, durationMs: t.durationMs, flaky: t.flaky, tags: t.tags, rule: t.rule, confidence: t.confidence, assumed: t.assumed, kind: t.kind };
        } else if (childLevel === "layer") Object.assign(n, shares.find((l) => l.layer === k));
        return n;
      })
      .sort((a, b) =>
        childLevel === "layer" ? LAYERS.indexOf(a.key         ) - LAYERS.indexOf(b.key         ) : childLevel === "test" ? (a.leaf .line - b.leaf .line) : b.tests - a.tests || a.key.localeCompare(b.key),
      );
  }
  return { grouping, path, levels, node: self, layers: shares, confidence: confidenceOf(tests), inversion: invertedOf(shares) };
}

/** Each layer's share of all tests, of measured run time and of the covered lines of layer-tagged coverage reports; null where nothing was measured. */
function layerShares(tests        , cov                                   ) {
  const timed = tests.filter((t) => t.durationMs != null);
  const ms = (l       ) => sum(timed.filter((t) => t.layer === l), (t) => t.durationMs );
  const totalMs = sum(timed, (t) => t.durationMs );
  const totalHit = sum([...cov.byLayer.values()], (c) => c.lh);
  return LAYERS.map((layer) => {
    const n = tests.filter((t) => t.layer === layer).length;
    return {
      layer,
      tests: n,
      share: tests.length ? n / tests.length : null,
      runtimeShare: timed.length && totalMs ? ms(layer) / totalMs : null,
      coverageShare: cov.byLayer.has(layer) && totalHit ? cov.byLayer.get(layer) .lh / totalHit : null,
    };
  });
}

/** How the layers were decided: the share set by config, markers or framework imports (rules 1 and 2), and the share that is only the unit default. Descriptive. */
function confidenceOf(tests        ) {
  if (!tests.length) return { tests: 0, explicit: null, assumed: null };
  const explicit = tests.filter((t) => /^(config|marker|import):/.test(t.rule)).length;
  return { tests: tests.length, explicit: explicit / tests.length, assumed: tests.filter((t) => t.assumed).length / tests.length };
}

/** The shape differs from the classic pyramid when end-to-end tests outnumber unit tests. A description, never a grade. */
const invertedOf = (layers                                ) => (layers.find((l) => l.layer === "e2e") .share ?? 0) > (layers.find((l) => l.layer === "unit") .share ?? 0);

const score = (candidate        , parts          ) => parts.filter((p) => !/^(tests?|spec|__tests__|\.)$/.test(p) && candidate.includes(`${p}/`)).length;

/** Test counts and pass rates per report run, and overall coverage per coverage report version. */
export function testHistory(db              ) {
  const runs = db
    .prepare(
      `select r.at, r.path, count(t.id) as tests, sum(t.status = 'failed') as failed, sum(t.status = 'skipped') as skipped, sum(coalesce(t.duration_ms, 0)) as ms
         from test_reports r left join test_cases t on t.report = r.path || '@' || substr(r.hash, 1, 12)
        where r.kind = 'tests' group by r.path, r.hash order by r.at`,
    )
    .all()                                                                                              ;
  const coverage = db
    .prepare(
      `select r.at, r.path, r.layer, sum(c.lines_total) as lt, sum(c.lines_hit) as lh, sum(c.branches_total) as bt, sum(c.branches_hit) as bh
         from test_reports r join coverage_files c on c.report = r.path || '@' || substr(r.hash, 1, 12)
        where r.kind = 'coverage' group by r.path, r.hash order by r.at`,
    )
    .all()                                                                                                        ;
  // One project-wide point per test run: each report path's newest version so far, summed, with
  // reports written within a few minutes of each other (one run of the suite) read as one point.
  const runPoints = timeline(runs, (latest) => {
    const all = [...latest.values()];
    return { tests: sum(all, (r) => r.tests), failed: sum(all, (r) => Number(r.failed ?? 0)), skipped: sum(all, (r) => Number(r.skipped ?? 0)), ms: sum(all, (r) => r.ms), reports: all.length };
  });
  const covPoints = timeline(coverage, (latest) => {
    const all = [...latest.values()];
    const [lt, lh, bt, bh] = [sum(all, (c) => c.lt), sum(all, (c) => c.lh), sum(all, (c) => c.bt), sum(all, (c) => c.bh)];
    return { lines: lt ? lh / lt : null, branches: bt ? bh / bt : null, reports: all.length };
  });
  return { runs: runPoints, coverage: covPoints };
}

const RUN_GAP_MS = 10 * 60_000;
const sum =    (xs     , f                  ) => xs.reduce((s, x) => s + (f(x) || 0), 0);

/** Folds report versions (sorted by time) into points, one per cluster of reports written together. */
function timeline                                           (rows     , point                               )                         {
  const latest = new Map           ();
  const out                         = [];
  rows.forEach((r, i) => {
    latest.set(r.path, r);
    const next = rows[i + 1];
    if (!next || next.at - r.at > RUN_GAP_MS) out.push({ at: r.at, ...point(latest) });
  });
  return out;
}

/** Finds every test in the project's source. */
export function discover(root        )              {
  const out              = [];
  for (const f of testFiles(root)) {
    try {
      const st = statSync(join(root, f));
      if (st.size > 2 * 1024 * 1024) continue;
      const text = readFileSync(join(root, f), "utf8");
      // Every test in the file shares the one head of text the classifier reads.
      const head = text.slice(0, 64 * 1024);
      out.push(...findTests(f, text).map((t) => ({ ...t, text: head })));
    } catch {
      /* vanished */
    }
  }
  return out;
}
