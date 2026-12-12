/**
 * What a project has set up for Claude Code, wherever it comes from: hook scripts wired in the
 * project's, its local and your user settings; skills and agents in the project's .claude/, your
 * ~/.claude/ and installed plugins. Coverage and the improvements compare it with what ran.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { claudeHome } from "../core/paths.ts";
import { type Family, PRODUCT_LABEL } from "./products/port.ts";

export type Scope = "project" | "user" | "plugin";
export interface Defined {
  hooks: string[];
  /** Hook rules with their modes, when the project names them (a `.claude/process.json`). */
  rules: Record<string, string>;
  skills: string[];
  agents: string[];
  /** Each skill's SKILL.md size in characters, for what a load adds to the context. */
  skillChars?: Record<string, number>;
  /** Where each hook, skill and agent is defined. */
  where?: Record<string, Scope>;
  /** The event each hook script is wired to (its first), for its time budget. */
  hookEvents?: Record<string, string>;
  /**
   * Each event's hooks in the order Claude Code numbers them ("command hook 3"): the project's
   * settings, its local settings, plugins, then your user settings (as DFH's transcripts show:
   * the project's hooks take the first places and a user hook never takes one before them).
   */
  hookOrder?: Record<string, HookSlot[]>;
}

export interface HookSlot {
  name: string;
  /** The tools it runs for ("" or "*": all). */
  matcher: string;
  timeoutMs: number | null;
}

const json = (f: string): Record<string, any> => {
  try {
    return JSON.parse(readFileSync(f, "utf8"));
  } catch {
    return {};
  }
};

/** `bash "$CLAUDE_PROJECT_DIR"/.claude/hooks/after-edit.sh` → `after-edit`; `npx prettier …` → `npx`. */
export function hookName(command: string): string {
  return (
    command.match(/([\w.-]+)\.(sh|ts|js|mjs|cjs|py|rb)\b/)?.[1] ??
    basename(command.trim().split(/\s+/)[0] ?? "hook")
  );
}

/** Hook scripts in one settings file's `hooks`, with the event each is wired to. */
function hooksIn(settings: Record<string, any>): [string, string][] {
  const out: [string, string][] = [];
  for (const [event, groups] of Object.entries(settings.hooks ?? {}))
    for (const g of Array.isArray(groups) ? groups : [])
      for (const h of Array.isArray(g?.hooks) ? g.hooks : [])
        if (typeof h?.command === "string") out.push([hookName(h.command), event]);
  return out;
}

/** One settings file's hooks, in order, by event. */
function slotsIn(settings: Record<string, any>, into: Record<string, HookSlot[]>) {
  for (const [event, groups] of Object.entries(settings.hooks ?? {}))
    for (const g of Array.isArray(groups) ? groups : [])
      for (const h of Array.isArray(g?.hooks) ? g.hooks : [])
        (into[event] ??= []).push({
          name: typeof h?.command === "string" ? hookName(h.command) : `${h?.type ?? "other"} hook`,
          matcher: typeof g?.matcher === "string" ? g.matcher : "",
          timeoutMs: typeof h?.timeout === "number" ? h.timeout * 1000 : null,
        });
}

/** Skill folders (with SKILL.md) and agent files (.md) under a .claude-like folder. */
function skillsAndAgents(dir: string, prefix = "") {
  const skills: [string, string][] = [];
  const agents: string[] = [];
  const sd = join(dir, "skills");
  if (existsSync(sd))
    for (const d of readdirSync(sd))
      if (existsSync(join(sd, d, "SKILL.md"))) skills.push([`${prefix}${d}`, join(sd, d, "SKILL.md")]);
  const ad = join(dir, "agents");
  if (existsSync(ad))
    for (const f of readdirSync(ad)) if (f.endsWith(".md")) agents.push(`${prefix}${f.slice(0, -3)}`);
  return { skills, agents };
}

/** Installed plugins: folders under ~/.claude/plugins with a .claude-plugin/plugin.json, a few levels down. */
function pluginRoots(base: string, depth = 5): string[] {
  if (!existsSync(base) || depth < 0) return [];
  if (existsSync(join(base, ".claude-plugin", "plugin.json"))) return [base];
  const out: string[] = [];
  for (const d of readdirSync(base)) {
    const p = join(base, d);
    if (d.startsWith(".") || !statSync(p).isDirectory()) continue;
    out.push(...pluginRoots(p, depth - 1));
  }
  return out;
}

/** One installed plugin: its folder, its `name@marketplace` key and install scope when the install list names them. */
export interface InstalledPlugin {
  path: string;
  key: string | null;
  scope: string | null;
  projectPath: string | null;
}

/**
 * Installed plugins only, not every plugin a marketplace offers: the install paths in
 * installed_plugins.json, else what's under cache/ and synced/ (marketplaces/ holds the catalogues).
 */
export function installedPluginList(base: string): InstalledPlugin[] {
  const listed = json(join(base, "installed_plugins.json")).plugins;
  if (listed && typeof listed === "object") {
    const found = Object.entries(listed)
      .flatMap(([key, v]) => (Array.isArray(v) ? v : [v]).map((e: any) => ({ key, e })))
      .filter(({ e }) => typeof e?.installPath === "string" && existsSync(e.installPath))
      .map(({ key, e }) => ({ path: e.installPath as string, key, scope: typeof e.scope === "string" ? e.scope : null, projectPath: typeof e.projectPath === "string" ? e.projectPath : null }));
    if (found.length) return found;
  }
  return [...pluginRoots(join(base, "cache")), ...pluginRoots(join(base, "synced"))].map((path) => ({ path, key: null, scope: null, projectPath: null }));
}

/** The installed plugins' folders. */
export const installedPlugins = (base: string): string[] => installedPluginList(base).map((p) => p.path);

export function inventory(root: string, home = claudeHome()): Defined & { hookOrder: Record<string, HookSlot[]> } {
  const where: Record<string, Scope> = {};
  const hookEvents: Record<string, string> = {};
  const skillChars: Record<string, number> = {};
  const skills = new Set<string>();
  const agents = new Set<string>();
  const add = (scope: Scope, found: ReturnType<typeof skillsAndAgents>) => {
    for (const [s, file] of found.skills) {
      skills.add(s);
      where[`skill:${s}`] ??= scope;
      // Bytes stand in for characters: skills are mostly plain text.
      skillChars[s] ??= statSync(file).size;
    }
    for (const a of found.agents) {
      agents.add(a);
      where[`agent:${a}`] ??= scope;
    }
  };
  const hooks = new Set<string>();
  const wire = (scope: Scope, pairs: [string, string][]) => {
    for (const [h, event] of pairs) {
      hooks.add(h);
      where[`hook:${h}`] ??= scope;
      hookEvents[h] ??= event;
    }
  };
  const project = join(root, ".claude");
  const hookOrder: Record<string, HookSlot[]> = {};
  slotsIn(json(join(project, "settings.json")), hookOrder);
  slotsIn(json(join(project, "settings.local.json")), hookOrder);
  wire("project", hooksIn(json(join(project, "settings.json"))));
  wire("project", hooksIn(json(join(project, "settings.local.json"))));
  add("project", skillsAndAgents(project));
  wire("user", hooksIn(json(join(home, "settings.json"))));
  add("user", skillsAndAgents(home));
  // Uniquely named: the Skill tool names a plugin's skill "plugin:skill".
  const seenPlugins = new Set<string>();
  for (const p of installedPlugins(join(home, "plugins"))) {
    const name = String(json(join(p, ".claude-plugin", "plugin.json")).name ?? basename(p));
    if (seenPlugins.has(name)) continue;
    seenPlugins.add(name);
    add("plugin", skillsAndAgents(p, `${name}:`));
    wire("plugin", hooksIn(json(join(p, "hooks", "hooks.json"))));
    slotsIn(json(join(p, "hooks", "hooks.json")), hookOrder);
  }
  slotsIn(json(join(home, "settings.json")), hookOrder);
  const rules: Record<string, string> = {};
  for (const [k, v] of Object.entries(json(join(project, "process.json"))))
    if (!k.startsWith("_")) rules[k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)] =
      typeof v === "string" ? v : String((v as any)?.mode ?? "block");
  return {
    hooks: [...hooks],
    rules,
    skills: [...skills],
    agents: [...agents],
    skillChars,
    where,
    hookEvents,
    hookOrder,
  };
}

// ---------------------------------------------------------------- AI products

/** The files an AI product leaves behind, in the project and in the user's home folder. */
export interface ProductMarkers {
  family: Family;
  /** Project files read into every session: their size is a standing cost. */
  projectRules: string[];
  /** Other project files or folders that show the product is used. */
  projectMarkers: string[];
  /** Files or folders in the user's home that show the product is installed. */
  homeMarkers: string[];
  /** Instruction files in the user's home, read into every session in every project. */
  homeRules: string[];
}

/** Adding a product to detect is one more entry here. */
export const PRODUCT_MARKERS: ProductMarkers[] = [
  { family: "claude-code", projectRules: ["CLAUDE.md"], projectMarkers: [".claude"], homeMarkers: [".claude"], homeRules: [".claude/CLAUDE.md"] },
  { family: "cursor", projectRules: [".cursorrules"], projectMarkers: [".cursor"], homeMarkers: [".cursor"], homeRules: [] },
  { family: "windsurf", projectRules: [".windsurfrules"], projectMarkers: [".windsurf"], homeMarkers: [".codeium/windsurf"], homeRules: [".codeium/windsurf/memories/global_rules.md"] },
  { family: "codex", projectRules: ["AGENTS.md"], projectMarkers: [".codex"], homeMarkers: [".codex"], homeRules: [".codex/AGENTS.md"] },
  { family: "gemini-cli", projectRules: ["GEMINI.md"], projectMarkers: [".gemini"], homeMarkers: [".gemini"], homeRules: [".gemini/GEMINI.md"] },
  { family: "aider", projectRules: ["CONVENTIONS.md"], projectMarkers: [".aider.conf.yml", ".aider.chat.history.md"], homeMarkers: [".aider.conf.yml"], homeRules: [] },
  { family: "copilot", projectRules: [".github/copilot-instructions.md"], projectMarkers: [".github/instructions"], homeMarkers: [".config/github-copilot"], homeRules: [] },
];

/** An AI product found set up: in the project, or only in the user's home (and so in every project). */
export interface ProductFound {
  family: Family;
  label: string;
  scope: "project" | "user";
  /** What showed it, the project's first; home ones as ~/… */
  markers: string[];
  /** About four characters a token: the rule files read into every session before any work. */
  standingTokens: number;
}

const text = (f: string): string | null => {
  try {
    return readFileSync(f, "utf8");
  } catch {
    return null;
  }
};

/** The AI products a project uses, from the files they leave behind. */
export function detectProducts(root: string, home: string = homedir(), markers: ProductMarkers[] = PRODUCT_MARKERS): ProductFound[] {
  const found: ProductFound[] = [];
  for (const p of markers) {
    const seen: string[] = [];
    let chars = 0;
    const rules = (base: string, files: string[], show: (f: string) => string) => {
      for (const f of files) {
        const t = text(join(base, f));
        if (t === null) continue;
        seen.push(show(f));
        chars += t.length;
      }
    };
    rules(root, p.projectRules, (f) => f);
    for (const f of p.projectMarkers) if (existsSync(join(root, f))) seen.push(f);
    const inProject = seen.length > 0;
    for (const f of p.homeMarkers) if (existsSync(join(home, f))) seen.push(`~/${f}`);
    rules(home, p.homeRules, (f) => `~/${f}`);
    if (seen.length) found.push({ family: p.family, label: PRODUCT_LABEL[p.family], scope: inProject ? "project" : "user", markers: seen, standingTokens: Math.round(chars / 4) });
  }
  return found;
}
