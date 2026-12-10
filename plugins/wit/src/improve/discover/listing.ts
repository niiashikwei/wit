/**
 * The market (DISC-2): AI dev tools that could be added to a project (Claude Code plugins, MCP
 * servers, AI products), as the catalogs list them. The same tool is often listed in several
 * places; each listing keeps what its source knows, and merging keeps the most.
 */

export type ListingKind = "plugin" | "mcp" | "product";

/** What can be told about a tool without trying it: each is null when no source says. */
export interface Signals {
  reviewed: boolean | null;
  verifiedPublisher: boolean | null;
  pinned: boolean | null;
  license: string | null;
  updatedAt: number | null;
  archived: boolean | null;
  downloadsMonthly: number | null;
  stars: number | null;
  remote: boolean | null;
  secrets: string[] | null;
}

export interface Listing {
  id: string;
  kind: ListingKind;
  name: string;
  summary: string;
  keywords: string[];
  publisher: string | null;
  repository: string | null;
  homepage: string | null;
  /** How to add it, as commands or steps to show; Wit runs none of them. */
  install: string[];
  uninstall: string[];
  /** The id it would have once installed (plugin:<name>, mcp:<server>, product:<family>). */
  toolId: string | null;
  npm: string | null;
  signals: Signals;
  sources: string[];
}

export const NO_SIGNALS: Signals = { reviewed: null, verifiedPublisher: null, pinned: null, license: null, updatedAt: null, archived: null, downloadsMonthly: null, stars: null, remote: null, secrets: null };

const HOSTED = new Set(["github.com", "gitlab.com", "bitbucket.org"]);

/** A repository URL in one form (https://host/owner/repo, lower case on GitHub); null when it isn't one. */
export function normalizeRepo(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  let text = raw.trim().replace(/^git\+/, "");
  const ssh = text.match(/^git@([^:]+):(.+)$/);
  if (ssh) text = `https://${ssh[1]}/${ssh[2]}`;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split("/").filter(Boolean).map((p) => p.replace(/\.git$/, ""));
  if (!HOSTED.has(host)) return `https://${host}/${parts.join("/")}`;
  const path = parts.slice(0, 2).join("/");
  return `https://${host}/${host === "github.com" ? path.toLowerCase() : path}`;
}

type Input = Partial<Omit<Listing, "sources" | "signals">> & Pick<Listing, "id" | "kind" | "name"> & { source: string; signals?: Partial<Signals> };

/** A listing from one source, with everything it doesn't say left empty or unknown. */
export function listing({ source, ...given }: Input): Listing {
  return { summary: "", keywords: [], publisher: null, repository: null, homepage: null, install: [], uninstall: [], toolId: null, npm: null, ...given, signals: { ...NO_SIGNALS, ...given.signals }, sources: [source] };
}

const union = <T>(a: T[], b: T[]) => [...new Set([...a, ...b])];
/** A reassuring signal counts when any source gives it. */
const anyTrue = (a: boolean | null, b: boolean | null) => (a === true || b === true ? true : (a ?? b));
const maxOf = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.max(a, b));

function merge(a: Listing, b: Listing): Listing {
  const s = a.signals, t = b.signals;
  return {
    ...a,
    summary: a.summary || b.summary,
    keywords: union(a.keywords, b.keywords),
    publisher: a.publisher ?? b.publisher,
    repository: a.repository ?? b.repository,
    homepage: a.homepage ?? b.homepage,
    install: a.install.length ? a.install : b.install,
    uninstall: a.uninstall.length ? a.uninstall : b.uninstall,
    toolId: a.toolId ?? b.toolId,
    npm: a.npm ?? b.npm,
    signals: {
      reviewed: anyTrue(s.reviewed, t.reviewed),
      verifiedPublisher: anyTrue(s.verifiedPublisher, t.verifiedPublisher),
      pinned: anyTrue(s.pinned, t.pinned),
      license: s.license ?? t.license,
      updatedAt: maxOf(s.updatedAt, t.updatedAt),
      archived: anyTrue(s.archived, t.archived),
      remote: anyTrue(s.remote, t.remote),
      downloadsMonthly: maxOf(s.downloadsMonthly, t.downloadsMonthly),
      stars: maxOf(s.stars, t.stars),
      secrets: s.secrets || t.secrets ? union(s.secrets ?? [], t.secrets ?? []) : null,
    },
    sources: union(a.sources, b.sources),
  };
}

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/** The same tool from several catalogs becomes one listing: matched by npm package, else kind and name, unless their repositories differ. */
export function mergeListings(lists: Listing[][]): Listing[] {
  const groups = new Map<string, Listing[]>();
  const out: Listing[] = [];
  for (const l of lists.flat()) {
    const key = l.npm ? `npm:${l.npm}` : `${l.kind}:${slug(l.name)}`;
    const group = groups.get(key) ?? groups.set(key, []).get(key)!;
    const i = group.findIndex((g) => !g.repository || !l.repository || g.repository === l.repository);
    if (i < 0) {
      group.push(l);
      out.push(l);
    } else {
      const merged = merge(group[i]!, l);
      out[out.indexOf(group[i]!)] = merged;
      group[i] = merged;
    }
  }
  return out;
}
