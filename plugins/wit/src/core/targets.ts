/**
 * Targets (TARGET-1..4): what "good" means for this project, so scores are against what you want,
 * not someone else's idea of quality. Called targets so they don't clash with `/goal`.
 * Each target is one entry in TARGETS. A project tunes them in `.claude/wit/goals.yml` (the legacy
 * folder's goals.yml is read when that is missing); with no file, every target with a default is used.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { LEGACY_DIR } from "./paths.ts";

/** Everything targets are measured from, for one window. */
export interface Measures {
  tdd: { testFirstRate: number | null; redGreenRate: number | null; verifiedRate: number | null };
  design: { filesPerCommit: number | null; newFileShare: number | null; largeFileGrowth: number | null; survivalAi: number | null };
  testTouchAi: number | null;
  cacheHit: number | null;
  /** Null when nothing in the window had a price. */
  spend: number | null;
  days: number;
  costPerPrompt: number | null;
  toolErrorRate: number | null;
}

export type Principle = "TDD" | "SOLID" | "Quality" | "Cost";

export interface TargetDef {
  id: string;
  label: string;
  principle: Principle;
  how: string;
  unit: "pct" | "usd" | "count";
  direction: "higher" | "lower";
  /** Null: used only when the file sets a target. */
  defaultTarget: number | null;
  defaultWeight: number;
  /** The health metric (definitions registry id) this target grades, if any; `complement` when the metric is 1 − the target's value. */
  metric: { id: string; complement?: true } | null;
  value(m: Measures): number | null;
}

export const TARGETS: TargetDef[] = [
  { id: "tdd_test_first", label: "Tests written before code", principle: "TDD", unit: "pct", direction: "higher", defaultTarget: 0.8, defaultWeight: 3, metric: null, how: "Share of code episodes that came after a test was written in the same session.", value: (m) => m.tdd.testFirstRate },
  { id: "tdd_red_green", label: "Failing test seen before the fix", principle: "TDD", unit: "pct", direction: "higher", defaultTarget: 0.6, defaultWeight: 2, metric: null, how: "Share of code episodes preceded by a new test that was run and failed (red → green).", value: (m) => m.tdd.redGreenRate },
  { id: "tests_verified", label: "Changes verified by a passing run", principle: "TDD", unit: "pct", direction: "higher", defaultTarget: 0.9, defaultWeight: 2, metric: null, how: "Share of code episodes followed by a passing test run before the next one.", value: (m) => m.tdd.verifiedRate },
  { id: "tests_in_commits", label: "AI commits that include tests", principle: "TDD", unit: "pct", direction: "higher", defaultTarget: 0.5, defaultWeight: 1, metric: null, how: "Share of AI-assisted commits (any product's co-author trailer) that change a test file.", value: (m) => m.testTouchAi },
  { id: "focused_changes", label: "Code files per commit", principle: "SOLID", unit: "count", direction: "lower", defaultTarget: 5, defaultWeight: 2, metric: null, how: "Median source files a commit touches; changes that sprawl suggest tangled responsibilities.", value: (m) => m.design.filesPerCommit },
  { id: "large_file_growth", label: "New code piling into large files", principle: "SOLID", unit: "pct", direction: "lower", defaultTarget: 0.25, defaultWeight: 2, metric: null, how: "Share of added source lines that went into files already 400+ lines long.", value: (m) => m.design.largeFileGrowth },
  { id: "new_code_in_new_files", label: "New code in new files", principle: "SOLID", unit: "pct", direction: "higher", defaultTarget: 0.3, defaultWeight: 1, metric: null, how: "Share of added source lines in files the commit created (open/closed).", value: (m) => m.design.newFileShare },
  { id: "ai_survival", label: "AI code still there after 30 days", principle: "Quality", unit: "pct", direction: "higher", defaultTarget: 0.85, defaultWeight: 2, metric: { id: "ai.rework", complement: true }, how: "Share of AI-added lines not redone within 30 days.", value: (m) => m.design.survivalAi },
  { id: "tool_errors", label: "Tool calls that fail", principle: "Quality", unit: "pct", direction: "lower", defaultTarget: 0.05, defaultWeight: 1, metric: { id: "process.toolErrorRate" }, how: "Of the agent's tool calls that finished, the share that returned an error.", value: (m) => m.toolErrorRate },
  { id: "cache_hit", label: "Input served from cache", principle: "Cost", unit: "pct", direction: "higher", defaultTarget: 0.8, defaultWeight: 1, metric: { id: "tokens.cacheHitRate" }, how: "Share of input tokens read from the prompt cache.", value: (m) => m.cacheHit },
  { id: "cost_per_prompt", label: "Cost per prompt", principle: "Cost", unit: "usd", direction: "lower", defaultTarget: null, defaultWeight: 1, metric: null, how: "Estimated model cost (priced usage only) divided by the prompts you typed.", value: (m) => m.costPerPrompt },
  { id: "monthly_spend", label: "Monthly spend", principle: "Cost", unit: "usd", direction: "lower", defaultTarget: null, defaultWeight: 1, metric: null, how: "Estimated model cost at list prices, scaled to 30 days.", value: (m) => (m.days && m.spend !== null ? (m.spend * 30) / m.days : null) },
];

// ---------------------------------------------------------------- the goals file: a small YAML subset

export type Scalar = string | number | boolean;
export type YamlDoc = Record<string, Scalar | Record<string, Scalar>>;

function scalar(raw: string): Scalar {
  const v = raw.trim();
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  if (v === "true" || v === "false") return v === "true";
  const q = v.match(/^(["'])(.*)\1$/);
  return q ? q[2]! : v;
}

/** The line without its comment: a # at the start or after whitespace, outside quotes. */
function uncomment(line: string): string {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "#" && (i === 0 || /\s/.test(line[i - 1]!))) return line.slice(0, i);
  }
  return line;
}

/** Top-level keys holding a scalar or a one-level map of scalars; anything else names its line. */
export function parseYaml(text: string): YamlDoc {
  const doc: YamlDoc = {};
  let open: Record<string, Scalar> | null = null;
  text.split(/\r?\n/).forEach((rawLine, i) => {
    const n = i + 1;
    const line = uncomment(rawLine).replace(/\s+$/, "");
    if (!line.trim()) return;
    const indent = line.length - line.trimStart().length;
    const body = line.trim();
    if (body.startsWith("- ")) throw new Error(`line ${n}: lists aren't supported in a targets file`);
    const m = body.match(/^([\w.-]+):(?:\s+(.*))?$/);
    if (!m) throw new Error(`line ${n}: expected "key: value"`);
    const key = m[1]!, value = m[2];
    if (indent === 0) {
      if (!value) doc[key] = open = {};
      else {
        open = null;
        doc[key] = scalar(value);
      }
    } else {
      if (!open) throw new Error(`line ${n}: indented line with no section above it`);
      if (!value) throw new Error(`line ${n}: only one level of nesting is supported`);
      open[key] = scalar(value);
    }
  });
  return doc;
}

// ---------------------------------------------------------------- profile and score

export interface ProfileTarget {
  def: TargetDef;
  target: number;
  weight: number;
}

export interface Profile {
  targets: ProfileTarget[];
  warnings: string[];
  /** The file read, relative to the project; null for the defaults. */
  from: string | null;
}

export const TARGETS_FILE = join(".claude", "wit", "goals.yml");
export const LEGACY_TARGETS_FILE = join(LEGACY_DIR, "goals.yml");
const byId = new Map(TARGETS.map((t) => [t.id, t]));
const defaults = (): ProfileTarget[] => TARGETS.filter((t) => t.defaultTarget !== null).map((def) => ({ def, target: def.defaultTarget!, weight: def.defaultWeight }));

/** The profile from a targets file's text (null: no file, the defaults). */
export function parseProfile(text: string | null, from: string | null = TARGETS_FILE): Profile {
  if (text === null) return { targets: defaults(), warnings: [], from: null };
  let doc: YamlDoc;
  try {
    doc = parseYaml(text);
  } catch (e) {
    return { targets: defaults(), warnings: [`${from}: ${(e as Error).message}; using the default targets`], from: null };
  }
  const targets: ProfileTarget[] = [];
  const warnings: string[] = [];
  for (const [id, raw] of Object.entries(doc)) {
    const def = byId.get(id);
    if (!def) {
      warnings.push(`${from}: unknown target "${id}" (known: ${TARGETS.map((t) => t.id).join(", ")})`);
      continue;
    }
    const opts = typeof raw === "object" ? raw : { target: raw };
    const target = typeof opts.target === "number" ? opts.target : def.defaultTarget;
    if (target === null) {
      warnings.push(`${from}: "${id}" needs a numeric target`);
      continue;
    }
    targets.push({ def, target, weight: typeof opts.weight === "number" ? opts.weight : def.defaultWeight });
  }
  return { targets, warnings, from };
}

/** The project's profile: `.claude/wit/goals.yml`, else the legacy folder's goals.yml, else the defaults. */
export function loadProfile(root: string): Profile {
  for (const f of [TARGETS_FILE, LEGACY_TARGETS_FILE])
    if (existsSync(join(root, f))) return parseProfile(readFileSync(join(root, f), "utf8"), f);
  return parseProfile(null);
}

export type TargetStatus = "met" | "close" | "missed" | "no-data";

export interface TargetResult {
  id: string;
  label: string;
  principle: Principle;
  how: string;
  unit: TargetDef["unit"];
  direction: TargetDef["direction"];
  metric: TargetDef["metric"];
  target: number;
  weight: number;
  value: number | null;
  previous: number | null;
  /** 0–1: how much of the target is reached. */
  attainment: number | null;
  status: TargetStatus;
}

export interface TargetScore {
  /** Weighted mean attainment over targets with data, 0 to 100; null when none have data. */
  score: number | null;
  met: number;
  measured: number;
  total: number;
  targets: TargetResult[];
  warnings: string[];
  from: string | null;
}

export function attainment(value: number, target: number, direction: TargetDef["direction"]): number {
  if (direction === "higher") return target <= 0 ? 1 : Math.min(1, value / target);
  return value <= target ? 1 : target / value;
}

/** An attainment read as a status, the one reading the Targets list and the health scorecard share: met at 1, close from 0.8, missed below. */
export function attainmentStatus(a: number): Exclude<TargetStatus, "no-data"> {
  return a >= 1 ? "met" : a >= 0.8 ? "close" : "missed";
}

export function scoreTargets(profile: Profile, now: Measures, before: Measures | null): TargetScore {
  let weighted = 0, weights = 0;
  const targets = profile.targets.map((t): TargetResult => {
    const value = t.def.value(now);
    const a = value === null ? null : attainment(value, t.target, t.def.direction);
    if (a !== null) {
      weighted += a * t.weight;
      weights += t.weight;
    }
    return {
      id: t.def.id, label: t.def.label, principle: t.def.principle, how: t.def.how, unit: t.def.unit, direction: t.def.direction, metric: t.def.metric,
      target: t.target, weight: t.weight, value, previous: before ? t.def.value(before) : null, attainment: a,
      status: a === null ? "no-data" : attainmentStatus(a),
    };
  });
  return {
    // 0 to 100, as targets.score is defined.
    score: weights ? (weighted / weights) * 100 : null,
    met: targets.filter((t) => t.status === "met").length,
    measured: targets.filter((t) => t.status !== "no-data").length,
    total: targets.length,
    targets, warnings: profile.warnings, from: profile.from,
  };
}

/** The targets file `wit targets init` writes: every default target, with what it means. */
export function defaultTargetsFile(): string {
  const lines = ["# Wit targets: what \"good\" means for this project.", "# Remove a target to stop scoring it; change a target or weight to taste.", "# Rates are 0–1 (0.8 = 80%).", ""];
  for (const t of TARGETS) {
    const note = `# ${t.principle}: ${t.label} (${t.direction} is better)`;
    if (t.defaultTarget === null) lines.push(`# ${t.id}:`, `#   target: 400   ${note.slice(2)}`, "");
    else lines.push(`${`${t.id}:`.padEnd(26)}${note}`, `  target: ${t.defaultTarget}`, `  weight: ${t.defaultWeight}`, "");
  }
  return lines.join("\n");
}

/** Writes the default targets file, only when there is none (Wit writes to the project only when asked). */
export function initTargets(root: string): { file: string; written: boolean } {
  const file = join(root, TARGETS_FILE);
  if (existsSync(file)) return { file, written: false };
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, defaultTargetsFile());
  return { file, written: true };
}
