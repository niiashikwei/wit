/**
 * What a project could use more of (DISC-4), each told from its own data and files, with the
 * evidence and the words a listing must use to fit; a need an installed tool already meets isn't
 * raised. Topics are Wit's own fixed vocabulary: a project's files only pick which apply, and
 * nothing from the project itself is ever sent to a registry. Each kind of need is one entry.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { count, noun } from "../../core/count.ts";
import { gitOut } from "../../collect/git.ts";
import { type Listing } from "./listing.ts";
import { matchScore } from "./judge.ts";

export interface ProjectFacts {
  /** Names in the project's top folder. */
  files: Set<string>;
  /** Package names from package.json, requirements.txt and go.mod. */
  dependencies: Set<string>;
  /** The git remote's host (github.com), or null. */
  remoteHost: string | null;
}

/** The facts Discover reads, from the project's top folder and its git remote. */
export function projectFacts(root: string): ProjectFacts {
  let files: string[] = [];
  try {
    files = readdirSync(root);
  } catch {
    /* an unreadable folder has no facts */
  }
  const read = (f: string) => {
    try {
      return readFileSync(join(root, f), "utf8");
    } catch {
      return "";
    }
  };
  const deps = new Set<string>();
  try {
    const pkg = JSON.parse(read("package.json"));
    for (const k of ["dependencies", "devDependencies"]) for (const d of Object.keys(pkg[k] ?? {})) deps.add(d);
  } catch {
    /* no package.json */
  }
  for (const line of read("requirements.txt").split("\n")) {
    const m = line.trim().match(/^([A-Za-z0-9_.-]+)/);
    if (m) deps.add(m[1]!.toLowerCase());
  }
  for (const m of read("go.mod").matchAll(/^\s*(?:require\s+)?([\w.-]+\.[a-z]+\/[\w./-]+)\s+v/gm)) deps.add(m[1]!);
  const remote = gitOut(root, ["remote", "get-url", "origin"]).trim();
  const host = remote.match(/^(?:https?:\/\/|git@|ssh:\/\/git@)([^/:]+)/)?.[1] ?? null;
  return { files: new Set(files), dependencies: deps, remoteHost: host };
}

export interface Language {
  id: string;
  label: string;
  files: string[];
  lsp: string[];
}
export const LANGUAGES: Language[] = [
  { id: "typescript", label: "TypeScript", files: ["tsconfig.json"], lsp: ["typescript"] },
  { id: "javascript", label: "JavaScript", files: ["package.json"], lsp: ["typescript", "javascript"] },
  { id: "python", label: "Python", files: ["pyproject.toml", "requirements.txt", "setup.py", "Pipfile"], lsp: ["pyright", "python"] },
  { id: "go", label: "Go", files: ["go.mod"], lsp: ["gopls"] },
  { id: "rust", label: "Rust", files: ["Cargo.toml"], lsp: ["rust-analyzer", "rust"] },
  { id: "java", label: "Java", files: ["pom.xml", "build.gradle"], lsp: ["jdtls"] },
  { id: "ruby", label: "Ruby", files: ["Gemfile"], lsp: ["ruby"] },
];
export const detectLanguages = (f: ProjectFacts) => {
  const found = LANGUAGES.filter((l) => l.files.some((n) => f.files.has(n)));
  return found.some((l) => l.id === "typescript") ? found.filter((l) => l.id !== "javascript") : found;
};

export interface NeedContext {
  facts: ProjectFacts;
  installed: { id: string; label: string }[];
  listings: Listing[];
  /** Read, Grep and Glob calls in the range. */
  reads: number;
  aiCommits: number;
  /** The test-first target: its value is null until measured. */
  testFirst: { value: number | null; target: number };
  /** The share of input served from cache, and the tokens, in the range. */
  cache: { rate: number; tokens: number } | null;
  /** Tokens put into every session before you type (rule files), and the replies that re-read them, in the range. */
  standing: { tokens: number; replies: number };
  days: number;
}

export interface Need {
  id: string;
  label: string;
  evidence: string;
  /** What to ask the registries about: Wit's own vocabulary. */
  topics: string[];
  /** A listing fits when every group has one of its words. */
  terms: string[][];
}

const fmt = (n: number) => n.toLocaleString("en-US");
const pct = (n: number) => `${Math.round(n * 100)}%`;
const FRONT_ENDS = ["react", "vue", "svelte", "next", "nuxt", "@angular/core", "solid-js"];
const BROWSER_TESTS = ["@playwright/test", "playwright", "cypress", "puppeteer", "webdriverio"];
const HOSTS: Record<string, { id: string; label: string }> = { "github.com": { id: "github", label: "GitHub" }, "gitlab.com": { id: "gitlab", label: "GitLab" }, "bitbucket.org": { id: "bitbucket", label: "Bitbucket" } };

/** A service a project depends on, and what shows it: packages (a name, a prefix*, a Go module) or files in its top folder. */
export interface Service {
  id: string;
  label: string;
  kind: "database" | "payments" | "deployment" | "monitoring";
  deps?: string[];
  files?: string[];
  /** Other words a listing may use for it. */
  terms?: string[];
}
export const SERVICES: Service[] = [
  { id: "postgres", label: "PostgreSQL", kind: "database", deps: ["pg", "postgres", "psycopg", "psycopg2", "psycopg2-binary", "asyncpg", "github.com/jackc/pgx", "github.com/lib/pq"], terms: ["postgresql"] },
  { id: "mysql", label: "MySQL", kind: "database", deps: ["mysql", "mysql2", "pymysql", "mysqlclient", "github.com/go-sql-driver/mysql"] },
  { id: "mongodb", label: "MongoDB", kind: "database", deps: ["mongodb", "mongoose", "pymongo", "motor"], terms: ["mongo"] },
  { id: "redis", label: "Redis", kind: "database", deps: ["redis", "ioredis"] },
  { id: "supabase", label: "Supabase", kind: "database", deps: ["@supabase/supabase-js", "supabase"], files: ["supabase"] },
  { id: "firebase", label: "Firebase", kind: "database", deps: ["firebase", "firebase-admin"], files: ["firebase.json"] },
  { id: "prisma", label: "Prisma", kind: "database", deps: ["prisma", "@prisma/client"], files: ["prisma"] },
  { id: "stripe", label: "Stripe", kind: "payments", deps: ["stripe", "@stripe/*", "github.com/stripe/stripe-go"] },
  { id: "sentry", label: "Sentry", kind: "monitoring", deps: ["@sentry/*", "sentry-sdk"], files: [".sentryclirc"] },
  { id: "datadog", label: "Datadog", kind: "monitoring", deps: ["dd-trace", "datadog", "ddtrace"] },
  { id: "docker", label: "Docker", kind: "deployment", files: ["Dockerfile", "docker-compose.yml", "docker-compose.yaml", "compose.yaml"] },
  { id: "kubernetes", label: "Kubernetes", kind: "deployment", files: ["k8s", "helm", "kustomization.yaml"], terms: ["k8s"] },
  { id: "aws", label: "AWS", kind: "deployment", deps: ["aws-sdk", "@aws-sdk/*", "boto3"], files: ["cdk.json", "samconfig.toml", "serverless.yml"] },
  { id: "vercel", label: "Vercel", kind: "deployment", deps: ["vercel", "@vercel/*"], files: ["vercel.json", ".vercel"] },
  { id: "netlify", label: "Netlify", kind: "deployment", files: ["netlify.toml"] },
  { id: "cloudflare", label: "Cloudflare", kind: "deployment", deps: ["wrangler", "@cloudflare/*"], files: ["wrangler.toml", "wrangler.jsonc"] },
];
const KIND_WORD = { database: "a database", payments: "payments", deployment: "deployment", monitoring: "monitoring" };
/** A package matches a name, a prefix ending in *, or a Go module at any version. */
export const depMatches = (dep: string, pattern: string) => (pattern.endsWith("*") ? dep.startsWith(pattern.slice(0, -1)) : dep === pattern || dep.startsWith(`${pattern}/`));
/** Standing context this large (5% of a 200k window) is re-read on every reply, so it's worth trimming. */
export const HEAVY_STANDING = 10_000;

export const NEEDS: { id: string; detect(ctx: NeedContext): Need[] }[] = [
  {
    id: "language-server",
    detect: (ctx) =>
      ctx.reads < 50 ? [] : detectLanguages(ctx.facts).map((l) => ({
        id: `language-server:${l.id}`, label: `A ${l.label} language server`,
        evidence: `The agent read and searched files ${fmt(ctx.reads)} ${noun(ctx.reads, "time")} in the last ${count(ctx.days, "day")}; a ${l.label} language server answers "where is this defined, and what uses it" without reading whole files.`,
        topics: ["lsp"], terms: [["lsp", "language server"], l.lsp],
      })),
  },
  {
    id: "tdd",
    detect: (ctx) => {
      const t = ctx.testFirst;
      return t.value === null || t.value >= t.target ? [] : [{ id: "tdd", label: "Test-first habits", evidence: `Tests came before the code in ${pct(t.value)} of changes in the last ${count(ctx.days, "day")}, against your ${pct(t.target)} target.`, topics: ["tdd"], terms: [["tdd", "test-driven", "test driven"]] }];
    },
  },
  {
    id: "code-review",
    detect: (ctx) => (ctx.aiCommits < 5 ? [] : [{ id: "code-review", label: "A review step", evidence: `${fmt(ctx.aiCommits)} AI-assisted ${noun(ctx.aiCommits, "commit")} in the last ${count(ctx.days, "day")}; a review step catches problems before they land.`, topics: ["review"], terms: [["code review", "pr review", "pull request", "pull requests", "code reviewer"]] }]),
  },
  {
    id: "code-host",
    detect: (ctx) => {
      const host = HOSTS[ctx.facts.remoteHost ?? ""];
      return host ? [{ id: `code-host:${host.id}`, label: `${host.label} from the agent`, evidence: `Your code is on ${host.label} (from the git remote): issues, pull requests and CI are a tool call away.`, topics: [host.id], terms: [[host.id]] }] : [];
    },
  },
  {
    id: "service",
    detect: (ctx) =>
      SERVICES.flatMap((v) => {
        const why = [...ctx.facts.dependencies].find((d) => (v.deps ?? []).some((p) => depMatches(d, p))) ?? (v.files ?? []).find((f) => ctx.facts.files.has(f));
        return why ? [{ id: `service:${v.id}`, label: `${v.label} from the agent`, evidence: `The project depends on ${v.label} (${why}) for ${KIND_WORD[v.kind]}; a ${v.label} tool lets the agent look at it rather than guess.`, topics: [v.id], terms: [[v.id, ...(v.terms ?? [])]] }] : [];
      }),
  },
  {
    id: "browser-tests",
    detect: (ctx) => {
      const deps = [...ctx.facts.dependencies];
      const front = deps.find((d) => FRONT_ENDS.includes(d));
      if (!front || deps.some((d) => BROWSER_TESTS.includes(d))) return [];
      return [{ id: "browser-tests", label: "A browser for the agent", evidence: `It's a web front end (${front}) with no browser tests; a browser tool lets the agent see and check what it built.`, topics: ["playwright", "browser"], terms: [["playwright", "puppeteer", "browser automation", "browser testing", "browser"]] }];
    },
  },
  {
    id: "cache",
    detect: (ctx) => {
      const c = ctx.cache;
      if (!c || c.rate >= 0.5 || c.tokens < 1_000_000) return [];
      return [{ id: "cache", label: "A warmer prompt cache", evidence: `Only ${pct(c.rate)} of input was served from cache in the last ${count(ctx.days, "day")}; uncached input costs about ten times a cache read.`, topics: ["prompt cache"], terms: [["prompt cache", "prompt caching"], ["cold", "expire", "warm", "keep", "keeps"]] }];
    },
  },
  {
    id: "context",
    detect: (ctx) => {
      const s = ctx.standing;
      if (s.tokens < HEAVY_STANDING || !s.replies) return [];
      return [{
        id: "context", label: "Leaner standing context",
        evidence: `Your rule files put about ${fmt(s.tokens)} ${noun(s.tokens, "token")} into every session before you type, re-read on each of the ${fmt(s.replies)} replies in the last ${count(ctx.days, "day")}.`,
        topics: ["context"],
        // Trimming the context, not filling it: a server that pulls docs in doesn't meet it.
        terms: [["context", "context window", "tokens", "token"], ["trim", "trims", "lean", "leaner", "bloat", "reduce", "reduces", "cut", "cuts", "compress", "compression", "fewer", "smaller", "optimize", "optimizer", "wasted"]],
      }];
    },
  },
];

/** Every need the project has that nothing installed meets: by an installed tool's name, or its listing fitting the need. */
export function detectNeeds(ctx: NeedContext): Need[] {
  const installed = ctx.installed.map((t) => ({ name: t.label, listing: ctx.listings.find((l) => l.toolId === t.id) }));
  const met = (n: Need) => installed.some((t) => matchScore({ name: t.name, summary: "", keywords: [] }, n.terms) > 0 || (t.listing !== undefined && matchScore(t.listing, n.terms) > 0));
  return NEEDS.flatMap((r) => r.detect(ctx)).filter((n) => !met(n));
}
