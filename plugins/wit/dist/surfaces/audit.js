/**
 * The token audit, behind `wit audit [dir]` and `wit tokens` (the token-audit skill runs both):
 *
 * - audit: a static token-waste audit of a project's Claude Code setup, as JSON findings ranked by
 *   severity (CLAUDE.md size, MCP servers, skills/agents config, large unignored files). Token
 *   estimates use ~4 chars/token; treat them as relative, not exact.
 * - tokens: a summary of the local, privacy-safe metrics the hooks record (numbers only).
 */
import { lstatSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { count } from "../core/count.js";
import { floorDiv, get, isDict, lines, num, pyIndent, pyLen, pyRepr, pyRound, pyStr, pyText, pyType } from "../hooks/compat.js";
import { home } from "../hooks/store.js";

const SKIP_DIRS = new Set([".git", "node_modules", ".venv", "venv", "__pycache__", "dist", "build", ".next", "target"]);
const GENERATED = /(\.min\.(js|css)$|\.map$|package-lock\.json$|yarn\.lock$|pnpm-lock\.yaml$|poetry\.lock$|Cargo\.lock$|\.snap$)/;
const BIG_FILE = 512 * 1024;

                          
                                               
               
                  
                                 
              
 

const tokens = (text        ) => floorDiv(pyLen(text), 4);

/** A file's text with undecodable bytes dropped, or null when it can't be read. */
function read(path        )                {
  try {
    return pyText(readFileSync(path), false).replace(/�/g, "");
  } catch {
    return null;
  }
}

/** `os.path.join`: an absolute part starts the path over. */
const pyJoin = (...parts          ) => parts.reduce((a, p) => (p.startsWith("/") ? p : join(a, p)));

const finding = (severity                     , area        , message        , est = 0, fix = "")          => ({
  severity,
  area,
  message,
  est_tokens_per_session: est,
  fix,
});

/** `os.walk(top)`: each folder with its subfolders and files; symlinked folders are listed, not entered. */
function* walk(top        , prune                         = () => true)                                {
  let entries;
  try {
    entries = readdirSync(top, { withFileTypes: true });
  } catch {
    return;
  }
  const dirs           = [];
  const files           = [];
  for (const e of entries) {
    let isDir = e.isDirectory();
    if (e.isSymbolicLink())
      try {
        isDir = statSync(join(top, e.name)).isDirectory();
      } catch {
        isDir = false;
      }
    (isDir ? dirs : files).push(e.name);
  }
  yield [top, files];
  for (const d of dirs.filter(prune)) if (!lstatSync(join(top, d)).isSymbolicLink()) yield* walk(join(top, d), prune);
}

/** Python's `set(x)` over a JSON value: a dict's keys, a list's items, a string's characters. */
function members(v         )           {
  if (isDict(v)) return Object.keys(v);
  if (Array.isArray(v) || typeof v === "string") return [...v].map((x) => pyStr(x));
  throw new TypeError(`'${pyType(v)}' object is not iterable`);
}

function auditMemory(root        , out           ) {
  for (const rel of ["CLAUDE.md", ".claude/CLAUDE.md", "CLAUDE.local.md"]) {
    const text = read(join(root, rel));
    if (text === null) continue;
    const nLines = text.split("\n").length;
    const t = tokens(text);
    const imports = [...text.matchAll(/^@(\S+)/gm)].map((m) => m[1] );
    const imported = imports.reduce((a, i) => a + tokens(read(pyJoin(root, i)) ?? ""), 0);
    if (t + imported > 2500)
      out.push(
        finding(
          t + imported > 6000 ? "high" : "medium",
          "memory",
          `${rel}: ${count(nLines, "line")}, ~${count(t, "token")} (+~${imported} via @imports) loaded every session`,
          t + imported,
          "Keep only rules Claude needs every session; move reference material to linked docs read on demand.",
        ),
      );
    const codeBlocks = floorDiv((text.match(/^```/gm) ?? []).length, 2);
    if (codeBlocks > 5)
      out.push(finding("low", "memory", `${rel} has ${count(codeBlocks, "code block")}`, 0, "Point to example files instead of inlining code."));
  }
}

function auditMcp(root        , out           ) {
  const servers = new Set        ();
  const parse = (text        ) => {
    try {
      return { ok: true, v: JSON.parse(text) };
    } catch {
      return { ok: false, v: null };
    }
  };
  const cfg = read(join(root, ".mcp.json"));
  if (cfg) {
    const p = parse(cfg);
    if (p.ok) for (const s of members(get(p.v, "mcpServers", {}))) servers.add(s);
  }
  const user = read(join(process.env.HOME ?? "", ".claude.json"));
  if (user) {
    const p = parse(user);
    if (p.ok) {
      for (const s of members(get(p.v, "mcpServers", {}))) servers.add(s);
      const proj = get(get(p.v, "projects", {}), resolve(root), {}) || {};
      for (const s of members(get(proj, "mcpServers", {}))) servers.add(s);
    }
  }
  if (servers.size > 5)
    out.push(
      finding(
        "medium",
        "mcp",
        `${count(servers.size, "MCP server")} configured for this project: ${pyRepr([...servers].sort())}`,
        servers.size * 1500,
        "Disable servers this project doesn't use; tool schemas cost tokens unless tool search defers them.",
      ),
    );
}

function auditClaudeDir(root        , out           ) {
  for (const kind of ["skills", "agents"]) {
    const base = join(root, ".claude", kind);
    try {
      if (!statSync(base).isDirectory()) continue;
    } catch {
      continue;
    }
    for (const [dir, files] of walk(base))
      for (const fn of files) {
        if (!fn.endsWith(".md")) continue;
        const p = join(dir, fn);
        const text = read(p) ?? "";
        const rel = relative(root, p);
        const m = text.match(/^description:\s*(.+)$/m);
        if (m && pyLen(m[1] ) > 400)
          out.push(
            finding("low", kind, `${rel}: description is ${count(pyLen(m[1] ), "char")} (always in context)`, tokens(m[1] ), "Tighten to 1-2 sentences of trigger conditions."),
          );
        const newlines = text.split("\n").length - 1;
        if (kind === "skills" && fn === "SKILL.md" && newlines > 500)
          out.push(finding("low", kind, `${rel}: ${count(newlines, "line")}`, 0, "Move reference sections into separate files the skill reads on demand."));
        if (kind === "agents" && !/^model:/m.test(text))
          out.push(
            finding(
              "low",
              kind,
              `${rel}: no \`model:\` set, so it inherits the (possibly most expensive) main model`,
              0,
              "Set `model: haiku` for search agents, `sonnet` for routine work.",
            ),
          );
      }
  }
}

function auditFiles(root        , out           ) {
  const settings = (read(join(root, ".claude", "settings.json")) ?? "") + (read(join(root, ".claude", "settings.local.json")) ?? "");
  const hits                     = [];
  for (const [dir, files] of walk(root, (d) => !SKIP_DIRS.has(d)))
    for (const fn of files) {
      const p = join(dir, fn);
      let size        ;
      try {
        size = statSync(p).size;
      } catch {
        continue;
      }
      if (GENERATED.test(fn) || (size > BIG_FILE && !/\.(png|jpg|pdf|zip)$/.test(fn))) {
        const rel = relative(root, p);
        if (!settings.includes(rel)) hits.push([size, rel]);
      }
    }
  hits.sort((a, b) => b[0] - a[0] || (a[1] < b[1] ? 1 : -1)); // paths are unique, so never equal
  if (hits.length)
    out.push(
      finding(
        "medium",
        "files",
        `${hits.length} large/generated files not denied, e.g. ${pyRepr(hits.slice(0, 5).map((x) => x[1]))}`,
        0,
        'Add to .claude/settings.json: "permissions": {"deny": ["Read(./path/**)"]} for generated artifacts.',
      ),
    );
}

const CHECKS                                                     = [
  ["audit_memory", auditMemory],
  ["audit_mcp", auditMcp],
  ["audit_claude_dir", auditClaudeDir],
  ["audit_files", auditFiles],
];
const ORDER = { high: 0, medium: 1, low: 2, info: 3 };

/** `wit audit [dir]`: the findings for a project, worst first, as indented JSON. */
export function audit(dir = ".")         {
  const root = resolve(dir);
  const out            = [];
  for (const [name, check] of CHECKS)
    try {
      check(root, out);
    } catch (e) {
      // One broken check shouldn't sink the audit.
      out.push(finding("info", name, `check failed: ${(e         ).message}`));
    }
  out.sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || b.est_tokens_per_session - a.est_tokens_per_session);
  return pyIndent({ project: basename(root), findings: out });
}

/** `wit tokens`: the privacy-safe usage metrics (token mix, cache hits, tool outputs, guards, savings, tuning). */
export function tokenReport()         {
  let text        ;
  try {
    text = pyText(readFileSync(join(home(), "metrics.jsonl")));
  } catch (e) {
    if (!(e                         ).syscall) throw e;
    return "No metrics yet. They accumulate as you use Claude Code with the plugin enabled.";
  }
  const events                        = [];
  for (const line of lines(text))
    try {
      events.push(JSON.parse(line));
    } catch {
      /* a line cut short */
    }
  let tuning         ;
  try {
    tuning = JSON.parse(readFileSync(join(home(), "tuning.json"), "utf8"));
  } catch {
    tuning = {};
  }
  const of = (kind        ) => events.filter((e) => get(e, "e") === kind);
  const add = (m                     , k        , n        ) => m.set(k, (m.get(k) ?? 0) + n);
  const sessions = of("session");
  const tot = new Map                ();
  for (const s of sessions) for (const k of ["in", "out", "cr", "cc", "turns"]) add(tot, k, num(get(s, k, 0)));
  for (const k of ["in", "cr", "cc"]) add(tot, k, 0); // read once below, as Python's defaultdict did
  const prompt = tot.get("in")  + tot.get("cr")  + tot.get("cc") ;
  const toolBytes = new Map                ();
  const toolCalls = new Map                ();
  for (const e of of("tool")) {
    const t = keyOf(get(e, "t"));
    add(toolBytes, t, num(get(e, "b", 0)));
    add(toolCalls, t, 1);
  }
  const guards = new Map                ();
  for (const e of of("guard")) add(guards, `${pyStr(get(e, "r"))}:${pyStr(get(e, "d"))}`, 1);
  const saved = new Map                ();
  for (const e of of("saved")) add(saved, keyOf(get(e, "k")), num(get(e, "tok", 0)));
  const offloaded = of("offload");
  const history = get(tuning, "history", []);
  const report = {
    sessions: sessions.length,
    tokens_saved_estimate: {
      total: [...saved.values()].reduce((a, b) => a + b, 0),
      by_kind: Object.fromEntries(saved),
      note: "lower bound; ~4 bytes/token; counted once though avoided output would be re-sent each later turn",
    },
    subagent_offloads: {
      calls: offloaded.length,
      result_kb_returned: floorDiv(offloaded.reduce((a, e) => a + num(get(e, "b", 0)), 0), 1000),
    },
    tokens: Object.fromEntries(tot),
    cache_hit_rate: prompt ? pyRound(tot.get("cr")  / prompt, 3) : null,
    top_tool_outputs_kb: Object.fromEntries(
      [...toolBytes]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([k, v]) => [k, floorDiv(v, 1000)]),
    ),
    avg_kb_per_call: Object.fromEntries(
      [...toolBytes.keys()].slice(0, 8).map((k) => [k, floorDiv(floorDiv(toolBytes.get(k) , Math.max(1, toolCalls.get(k) )), 1000)]),
    ),
    guard_outcomes: Object.fromEntries(guards),
    compactions: of("compact").length,
    current_tuning: Object.fromEntries(["read_guard", "bash", "pinned", "tips"].map((k) => [k, get(tuning, k)])),
    recent_tuning_changes: Array.isArray(history) ? history.slice(-10) : history,
  };
  return pyIndent(report);
}

/** A JSON object key the way Python's json writes a dict key (None → "null"). */
const keyOf = (v         ) => (v === null || v === undefined ? "null" : typeof v === "string" ? v : JSON.stringify(v));
