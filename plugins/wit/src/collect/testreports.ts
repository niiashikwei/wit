/**
 * Test results and coverage from the reports a project's own test runs leave behind, in whatever
 * language: JUnit XML (most runners), lcov, Cobertura and JaCoCo XML, coverage.py JSON, Istanbul
 * JSON and Go cover profiles. Each version of a report is kept once (by content hash), so history
 * builds up as the tests run. Parsers are pure: text in, records out.
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { globRe, type WitConfig } from "../core/config.ts";
import { belowProject, WORKTREES } from "../core/paths.ts";
import { raiseOverlay } from "../core/store.ts";
import { stmt } from "./write.ts";
import { isRelease } from "./git.ts";
import { runGit, type GitRun } from "./gitrun.ts";
import { commitMapper, onMain } from "./reportCommits.ts";

export interface TestCase {
  id: string;
  name: string;
  suite: string | null;
  file: string | null;
  durationMs: number | null;
  status: "passed" | "failed" | "skipped";
}
export interface FileCoverage {
  file: string;
  linesTotal: number;
  linesHit: number;
  branchesTotal: number;
  branchesHit: number;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
export const unxml = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : +e.slice(1)) : (ENTITIES[e] ?? m),
  );

/** An XML start tag's attributes. */
export function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) out[m[1]!] = unxml(m[3] ?? m[4]!);
  return out;
}

/** JUnit XML (JUnit, pytest, Jest/Vitest junit reporters, node --test, Go, Maven, Gradle). */
export function parseJUnit(xml: string): TestCase[] {
  const out: TestCase[] = [];
  const seen = new Map<string, number>();
  // The file a suite names, for runners that put it on the suite rather than the case.
  const suites = [...xml.matchAll(/<testsuite\b([^>]*)>/g)].map((m) => ({ at: m.index!, a: attrs(m[1]!) }));
  const suiteAt = (i: number) => {
    let s: Record<string, string> | null = null;
    for (const x of suites) if (x.at < i) s = x.a;
    return s;
  };
  for (const m of xml.matchAll(/<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g)) {
    const a = attrs(m[1]!);
    const body = m[3] ?? "";
    const s = suiteAt(m.index!);
    const suite = a.classname || s?.name || null;
    const name = a.name || "(unnamed)";
    const file = a.file || s?.file || null;
    const base = `${file ?? suite ?? ""}::${name}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    const time = parseFloat(a.time ?? "");
    out.push({
      id: n > 1 ? `${base}#${n}` : base,
      name,
      suite,
      file,
      durationMs: Number.isFinite(time) ? Math.round(time * 1000 * 100) / 100 : null,
      status: /<(failure|error)\b/.test(body) ? "failed" : /<skipped\b/.test(body) ? "skipped" : "passed",
    });
  }
  return out;
}

const blank = (file: string): FileCoverage => ({ file, linesTotal: 0, linesHit: 0, branchesTotal: 0, branchesHit: 0 });

/** lcov (`SF:` … `end_of_record`): Jest, Vitest, c8, node --test, gcov, Rust, Dart… */
export function parseLcov(text: string): FileCoverage[] {
  const out: FileCoverage[] = [];
  let cur: FileCoverage | null = null;
  let da = { total: 0, hit: 0 };
  let br = { total: 0, hit: 0 };
  let explicit = { lf: false, brf: false };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("SF:")) {
      cur = blank(line.slice(3));
      da = { total: 0, hit: 0 };
      br = { total: 0, hit: 0 };
      explicit = { lf: false, brf: false };
    } else if (!cur) continue;
    else if (line.startsWith("DA:")) {
      da.total++;
      if (+(line.slice(3).split(",")[1] ?? 0) > 0) da.hit++;
    } else if (line.startsWith("BRDA:")) {
      br.total++;
      const taken = line.slice(5).split(",")[3];
      if (taken && taken !== "-" && +taken > 0) br.hit++;
    } else if (line.startsWith("LF:")) ((cur.linesTotal = +line.slice(3)), (explicit.lf = true));
    else if (line.startsWith("LH:")) cur.linesHit = +line.slice(3);
    else if (line.startsWith("BRF:")) ((cur.branchesTotal = +line.slice(4)), (explicit.brf = true));
    else if (line.startsWith("BRH:")) cur.branchesHit = +line.slice(4);
    else if (line === "end_of_record") {
      if (!explicit.lf) ((cur.linesTotal = da.total), (cur.linesHit = da.hit));
      if (!explicit.brf) ((cur.branchesTotal = br.total), (cur.branchesHit = br.hit));
      out.push(cur);
      cur = null;
    }
  }
  return out;
}

/** Cobertura XML (coverage.py xml, Istanbul cobertura, gcovr, .NET coverlet). */
export function parseCobertura(xml: string): FileCoverage[] {
  const by = new Map<string, { lines: Map<number, boolean>; bt: number; bh: number }>();
  for (const m of xml.matchAll(/<class\b([^>]*)>([\s\S]*?)<\/class>/g)) {
    const file = attrs(m[1]!).filename;
    if (!file) continue;
    const f = by.get(file) ?? { lines: new Map(), bt: 0, bh: 0 };
    for (const l of m[2]!.matchAll(/<line\b([^>]*?)\/?>/g)) {
      const a = attrs(l[1]!);
      const n = +(a.number ?? 0);
      f.lines.set(n, (f.lines.get(n) ?? false) || +(a.hits ?? 0) > 0);
      const cc = a["condition-coverage"]?.match(/\((\d+)\/(\d+)\)/);
      if (cc) ((f.bh += +cc[1]!), (f.bt += +cc[2]!));
    }
    by.set(file, f);
  }
  return [...by].map(([file, f]) => ({
    file,
    linesTotal: f.lines.size,
    linesHit: [...f.lines.values()].filter(Boolean).length,
    branchesTotal: f.bt,
    branchesHit: f.bh,
  }));
}

/** JaCoCo XML (Java, Kotlin): each source file's LINE and BRANCH counters. */
export function parseJaCoCo(xml: string): FileCoverage[] {
  const out: FileCoverage[] = [];
  for (const p of xml.matchAll(/<package\b([^>]*)>([\s\S]*?)<\/package>/g)) {
    const pkg = attrs(p[1]!).name ?? "";
    for (const s of p[2]!.matchAll(/<sourcefile\b([^>]*)>([\s\S]*?)<\/sourcefile>/g)) {
      const f = blank(`${pkg ? `${pkg}/` : ""}${attrs(s[1]!).name ?? ""}`);
      for (const c of s[2]!.matchAll(/<counter\b([^>]*?)\/>/g)) {
        const a = attrs(c[1]!);
        const missed = +(a.missed ?? 0);
        const covered = +(a.covered ?? 0);
        if (a.type === "LINE") ((f.linesTotal = missed + covered), (f.linesHit = covered));
        if (a.type === "BRANCH") ((f.branchesTotal = missed + covered), (f.branchesHit = covered));
      }
      out.push(f);
    }
  }
  return out;
}

/** coverage.py JSON (`coverage json`), Istanbul `coverage-final.json` or `coverage-summary.json`. */
export function parseCoverageJson(text: string): FileCoverage[] {
  let j: any;
  try {
    j = JSON.parse(text);
  } catch {
    return [];
  }
  if (!j || typeof j !== "object") return [];
  if (j.files && typeof j.files === "object" && j.meta)
    return Object.entries<any>(j.files).map(([file, f]) => ({
      file,
      linesTotal: f.summary?.num_statements ?? 0,
      linesHit: f.summary?.covered_lines ?? 0,
      branchesTotal: f.summary?.num_branches ?? 0,
      branchesHit: f.summary?.covered_branches ?? 0,
    }));
  const out: FileCoverage[] = [];
  for (const [file, f] of Object.entries<any>(j)) {
    if (file === "total" || !f || typeof f !== "object") continue;
    if (f.lines && typeof f.lines.total === "number")
      out.push({ file, linesTotal: f.lines.total, linesHit: f.lines.covered ?? 0, branchesTotal: f.branches?.total ?? 0, branchesHit: f.branches?.covered ?? 0 });
    else if (f.s && f.statementMap) {
      const lines = new Map<number, boolean>();
      for (const [id, loc] of Object.entries<any>(f.statementMap)) {
        const n = loc?.start?.line;
        if (typeof n === "number") lines.set(n, (lines.get(n) ?? false) || (f.s[id] ?? 0) > 0);
      }
      const branches = Object.values<any>(f.b ?? {}).flat() as number[];
      out.push({
        file: f.path ?? file,
        linesTotal: lines.size,
        linesHit: [...lines.values()].filter(Boolean).length,
        branchesTotal: branches.length,
        branchesHit: branches.filter((c) => c > 0).length,
      });
    }
  }
  return out;
}

/** A Go cover profile (`go test -coverprofile`): statements per file, by import path. */
export function parseGoCover(text: string, module: string | null = null): FileCoverage[] {
  const by = new Map<string, FileCoverage>();
  for (const line of text.split("\n")) {
    const m = line.match(/^(.+?):\d+\.\d+,\d+\.\d+ (\d+) (\d+)$/);
    if (!m) continue;
    let file = m[1]!;
    if (module && file.startsWith(`${module}/`)) file = file.slice(module.length + 1);
    const f = by.get(file) ?? blank(file);
    f.linesTotal += +m[2]!;
    if (+m[3]! > 0) f.linesHit += +m[2]!;
    by.set(file, f);
  }
  return [...by.values()];
}

/** Jest's and Vitest's JSON results (`--json`, the json reporter): each test with its file and time. */
export function parseJestJson(text: string): TestCase[] {
  let j: any;
  try {
    j = JSON.parse(text);
  } catch {
    return [];
  }
  const out: TestCase[] = [];
  for (const r of Array.isArray(j?.testResults) ? j.testResults : []) {
    const file = typeof r?.name === "string" ? r.name : null;
    for (const a of Array.isArray(r?.assertionResults) ? r.assertionResults : []) {
      const name = String(a?.title ?? a?.fullName ?? "");
      if (!name) continue;
      const suite = Array.isArray(a.ancestorTitles) && a.ancestorTitles.length ? a.ancestorTitles.join(" > ") : null;
      out.push({
        id: `${file ?? ""}::${a.fullName ?? name}`,
        name,
        suite,
        file,
        durationMs: typeof a.duration === "number" ? Math.round(a.duration) : null,
        status: a.status === "passed" ? "passed" : a.status === "failed" ? "failed" : "skipped",
      });
    }
  }
  return out;
}

export type ReportKind = "junit" | "jest" | "lcov" | "cobertura" | "jacoco" | "json" | "go";

/** What a report is, from its name and first bytes. */
export function sniff(path: string, head: string): ReportKind | null {
  if (/^\s*mode: (set|count|atomic)/.test(head)) return "go";
  if (/^(TN:|SF:)/m.test(head) && /\.(info|lcov)$/.test(path)) return "lcov";
  if (/<testsuites?\b|<testcase\b/.test(head)) return "junit";
  if (/<!DOCTYPE report|<report\b[^>]*name=/.test(head) && /<(package|sessioninfo)\b/.test(head)) return "jacoco";
  if (/<coverage\b/.test(head)) return "cobertura";
  if (/^\s*\{/.test(head) && path.endsWith(".json") && /"(numTotalTests|testResults)"\s*:/.test(head)) return "jest";
  if (/^\s*\{/.test(head) && path.endsWith(".json")) return "json";
  return null;
}

/** Where the usual runners write their reports, relative to the project. */
export const REPORT_GLOBS = [
  "coverage/lcov.info", "lcov.info", "coverage/*.info",
  "coverage/coverage-final.json", "coverage/coverage-summary.json", "coverage.json", "coverage/coverage.json",
  "coverage.xml", "coverage/cobertura-coverage.xml", "cobertura.xml", "coverage/coverage.xml",
  "target/site/jacoco/jacoco.xml", "build/reports/jacoco/test/jacocoTestReport.xml",
  "cover.out", "coverage.out", "c.out",
  "junit.xml", "test-results.xml", "report.xml", "test-results/**/*.xml", "test-reports/**/*.xml",
  "reports/**/*.xml", "coverage/junit.xml", "target/surefire-reports/*.xml", "target/failsafe-reports/*.xml",
  "build/test-results/**/*.xml", ".wit/**/*.{xml,info,json,out}",
  "test-results.json", "coverage/test-results.json", "jest-results.json", "vitest-results.json",
];

/** Folders that hold a monorepo's packages, when package.json names none. */
const WORKSPACES = ["apps", "packages", "libs", "services", "modules", "crates"];

/**
 * The report globs again under each package of a monorepo: the folders package.json's
 * `workspaces` names (`apps/*`), else the usual ones that exist.
 */
export function workspaceGlobs(base: string, globs = REPORT_GLOBS): string[] {
  let named: string[] = [];
  try {
    const w = JSON.parse(readFileSync(join(base, "package.json"), "utf8")).workspaces;
    const list = Array.isArray(w) ? w : Array.isArray(w?.packages) ? w.packages : [];
    named = list.filter((x: unknown): x is string => typeof x === "string" && !x.startsWith("!")).map((x: string) => x.replace(/\/+$/, ""));
  } catch {
    /* no package.json, or not JSON */
  }
  const dirs = named.length ? named : WORKSPACES.filter((d) => existsSync(join(base, d))).map((d) => `${d}/*`);
  return dirs.flatMap((d) => globs.map((g) => `${d}/${g}`));
}

/** At most this many worktrees are searched for reports, the most recently changed first. */
const MAX_WORKTREES = 20;

/**
 * Every report the project has, by its path in the project: in the checkout, its packages, and its
 * worktrees under .claude/worktrees (where work often runs). Where copies differ, the newest wins.
 */
export function findReports(root: string, extra: string[] = []): Map<string, string> {
  const wtDir = join(root, WORKTREES);
  let worktrees: string[] = [];
  try {
    worktrees = readdirSync(wtDir)
      .map((n) => join(wtDir, n))
      .filter((d) => statSync(d).isDirectory())
      .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
      .slice(0, MAX_WORKTREES);
  } catch {
    /* no worktrees */
  }
  const best = new Map<string, { full: string; at: number }>();
  for (const base of [root, ...worktrees])
    for (const p of findFiles(base, [...REPORT_GLOBS, ...workspaceGlobs(base), ...extra])) {
      const full = join(base, p);
      const at = statSync(full).mtimeMs;
      const had = best.get(p);
      if (!had || at > had.at) best.set(p, { full, at });
    }
  return new Map([...best].map(([p, v]) => [p, v.full]));
}

/**
 * A file named in a report, as a path in the project: absolute paths made relative (a worktree's
 * path counts as the project's), and a path relative to the report's package joined to it.
 */
export function projectPath(root: string, reportFull: string, reportRel: string, file: string): string {
  if (isAbsolute(file)) return rel(root, file);
  const base = reportFull.slice(0, reportFull.length - reportRel.length);
  // The package a report belongs to: the folder above its coverage/reports folder, else its own folder.
  const m = reportRel.match(/^(.*?)\/(?:coverage|reports?|test-results|test-reports|target|build)\//);
  const pkg = m ? m[1]! : reportRel.includes("/") ? reportRel.slice(0, reportRel.lastIndexOf("/")) : "";
  if (pkg && !existsSync(join(base, file)) && existsSync(join(base, pkg, file))) return `${pkg}/${file.replace(/^\.\//, "")}`;
  return file.replace(/^\.\//, "");
}

/** Lists files under `root` matching globs, without descending into dependency or VCS folders. */
export function findFiles(root: string, globs: string[], max = 2000): string[] {
  const res = globs.map(globRe);
  const out: string[] = [];
  const fixed = globs.filter((g) => !/[*?{]/.test(g));
  for (const g of fixed) if (existsSync(join(root, g))) out.push(g);
  const dirs = new Set(globs.filter((g) => /[*?{]/.test(g)).map((g) => g.split(/[*?{]/)[0]!.replace(/\/[^/]*$/, "")));
  const walk = (rel: string, depth: number) => {
    if (out.length >= max || depth > 6) return;
    let names: string[];
    try {
      names = readdirSync(join(root, rel));
    } catch {
      return;
    }
    for (const n of names) {
      if (SKIP.has(n)) continue;
      const p = rel ? `${rel}/${n}` : n;
      let st;
      try {
        st = statSync(join(root, p));
      } catch {
        continue;
      }
      if (st.isDirectory()) walk(p, depth + 1);
      else if (res.some((r) => r.test(p)) && !out.includes(p)) out.push(p);
    }
  };
  for (const d of dirs) if (d && existsSync(join(root, d))) walk(d, 0);
  if (dirs.has("")) walk("", 0);
  return out.slice(0, max);
}
export const SKIP = new Set(["node_modules", ".git", ".venv", "venv", "__pycache__", "vendor", ".tox", ".mypy_cache", ".pytest_cache", "worktrees"]);

/** A report path as the project sees it: relative to the root (a worktree's path counts as the project's), forward slashes (belowProject). */
export function rel(root: string, p: string): string {
  return belowProject(root, isAbsolute(p) ? p : join(root, p));
}

/** Every report keeps its newest KEEP versions, and up to CAP in all (DATA-5). */
const KEEP = 60;
const CAP = 200;

/**
 * Which versions of one report to keep, given newest first, each with the commit it maps to and that
 * commit's time: the newest `keep`; then, for each release, the newest version that ran on its commit;
 * then, for each commit on main's first-parent line, the newest version that ran on it; at most `cap`
 * in all. Releases and commits are taken newest commit first, by the commit's time (a late report of an
 * old commit can be newer than a newer commit's); a commit no longer read comes last.
 */
export function retained(
  versions: readonly { hash: string; mapped: string | null; mappedAt: number | null }[],
  releases: ReadonlySet<string>,
  onMain: (sha: string) => boolean,
  keep = KEEP,
  cap = CAP,
): Set<string> {
  const out = new Set(versions.slice(0, keep).map((v) => v.hash));
  // Stable: within one commit, still newest version first.
  const byCommit = [...versions].sort((a, b) => (b.mappedAt ?? -Infinity) - (a.mappedAt ?? -Infinity));
  const newestPer = (want: (sha: string) => boolean) => {
    const seen = new Set<string>();
    for (const v of byCommit) {
      if (!v.mapped || seen.has(v.mapped) || !want(v.mapped)) continue;
      seen.add(v.mapped);
      if (out.size < cap) out.add(v.hash);
    }
  };
  newestPer((sha) => releases.has(sha));
  newestPer(onMain);
  return out;
}

/**
 * Reads new versions of the project's test and coverage reports into the store. Returns how many
 * new report versions it read.
 */
export function ingestReports(db: DatabaseSync, root: string, cfg: WitConfig, run: GitRun = runGit): number {
  const layerOf = new Map(cfg.coverageReports.filter((c) => c.layer).map((c) => [rel(root, c.path), c.layer!]));
  const found = findReports(root, [...cfg.testReports, ...cfg.coverageReports.map((c) => rel(root, c.path))]);
  const module = goModule(root);
  // The commit each report version ran on, so flakiness and history can be told per commit.
  const commitOf = commitMapper(db, root, run);
  // The commits releases were cut from, read once per call.
  let releaseShas: Set<string> | undefined;
  const releases = () =>
    (releaseShas ??= new Set((stmt(db, "select name, coalesce(peeled_sha, sha) as sha from tags").all() as { name: string; sha: string }[]).filter((t) => isRelease(t.name, cfg)).map((t) => t.sha)));
  let n = 0;
  for (const [p, full] of found) {
    let text: string;
    let st;
    try {
      st = statSync(full);
      if (!st.isFile() || st.size > 64 * 1024 * 1024) continue;
      text = readFileSync(full, "utf8");
    } catch {
      continue;
    }
    const hash = createHash("sha1").update(text).digest("hex");
    if (stmt(db, "select 1 from test_reports where path = ? and hash = ?").get(p, hash)) continue;
    const kind = sniff(p, text.slice(0, 4096));
    if (!kind) continue;
    const at = Math.round(st.mtimeMs);
    const id = `${p}@${hash.slice(0, 12)}`;
    const layer = layerOf.get(p) ?? null;
    db.exec("begin immediate");
    try {
      const tests = kind === "junit" || kind === "jest";
      const where = (f: string) => projectPath(root, full, p, f);
      stmt(db, "insert into test_reports (path, hash, at, kind, framework, layer) values (?, ?, ?, ?, ?, ?)").run(p, hash, at, tests ? "tests" : "coverage", kind, layer);
      // A new version is always a change History's overlay reads (the as-of report, §4).
      raiseOverlay(db);
      const { sha, mapped } = commitOf(at, full);
      stmt(db, "insert or replace into report_commits (report, sha, mapped_sha) values (?, ?, ?)").run(id, sha, mapped);
      if (tests) {
        const put = stmt(db, "insert or replace into test_cases (report, id, name, suite, file, duration_ms, status, at, sha) values (?, ?, ?, ?, ?, ?, ?, ?, ?)");
        for (const t of kind === "junit" ? parseJUnit(text) : parseJestJson(text)) put.run(id, t.id, t.name, t.suite, t.file ? where(t.file) : null, t.durationMs, t.status, at, sha);
      } else {
        const files =
          kind === "lcov" ? parseLcov(text) : kind === "cobertura" ? parseCobertura(text) : kind === "jacoco" ? parseJaCoCo(text) : kind === "go" ? parseGoCover(text, module) : parseCoverageJson(text);
        const put = stmt(db, "insert or replace into coverage_files (report, file, lines_total, lines_hit, branches_total, branches_hit, at, layer) values (?, ?, ?, ?, ?, ?, ?, ?)");
        for (const f of files) put.run(id, where(f.file), f.linesTotal, f.linesHit, f.branchesTotal, f.branchesHit, at, layer);
      }
      // History, but not forever: the newest versions, and those a release or a main commit ran on.
      const versions = stmt(db, `select t.hash, rc.mapped_sha as mapped, c.at as mappedAt from test_reports t
        left join report_commits rc on rc.report = t.path || '@' || substr(t.hash, 1, 12)
        left join commits c on c.sha = rc.mapped_sha where t.path = ? order by t.at desc`).all(p) as { hash: string; mapped: string | null; mappedAt: number | null }[];
      const keep = retained(versions, releases(), (sha) => onMain(db, sha));
      for (const o of versions) {
        if (keep.has(o.hash)) continue;
        const oid = `${p}@${o.hash.slice(0, 12)}`;
        stmt(db, "delete from test_cases where report = ?").run(oid);
        stmt(db, "delete from coverage_files where report = ?").run(oid);
        stmt(db, "delete from report_commits where report = ?").run(oid);
        stmt(db, "delete from test_reports where path = ? and hash = ?").run(p, o.hash);
      }
      db.exec("commit");
      n++;
    } catch (e) {
      db.exec("rollback");
      throw e;
    }
  }
  return n;
}

function goModule(root: string): string | null {
  try {
    return goModulePath(readFileSync(join(root, "go.mod"), "utf8"));
  } catch {
    return null;
  }
}

/** The module path a go.mod declares; null when it names none (the code scan's resolver reads it too). */
export function goModulePath(text: string): string | null {
  return text.match(/^module\s+(\S+)/m)?.[1] ?? null;
}
