/**
 * Reads the project's git history into the store: every commit reachable from the main branch with
 * its files and line counts, which of them landed on main (its first-parent line), whether Claude
 * co-authored it, what it reverts, and the deploys the project's deploy rule (config.ts) makes of
 * them. Local only: it runs `git` (never a shell) and makes no network calls.
 */
import { isTestFile } from "../core/code.js";
                                                 
import { createHash } from "node:crypto";
                                                
import { globRe,                } from "../core/config.js";
import { stmt } from "./write.js";
import { getMeta, LINES_KEY, MAIN_BRANCH_KEY, overlaid, setMeta } from "../core/store.js";
import { runGit,                             } from "./gitrun.js";
import { pruneLinks } from "./tasklink.js";

                             
               
                
                  
 
                         
              
                    
                                                             
             
                                                  
                     
                 
                  
               
                      
 

const RS = "\x1e";
const US = "\x1f";
export const LOG_FORMAT = `${RS}%H${US}%P${US}%ct${US}%at${US}%an${US}%s${US}%b${US}`;

/** A git command's output, or null when it fails (not a repo, unknown ref). Runs through the one runner. */
export function git(root        , args          )                {
  const r = runGit(root, args);
  return r.ok ? r.stdout : null;
}

/** A git command's output, or nothing when it fails. */
export const gitOut = (root        , args          ) => git(root, args) ?? "";

/**
 * Parses `git log --numstat -z --format=LOG_FORMAT` output. Each file is `added\tdeleted\tpath\0`, a
 * rename `added\tdeleted\t\0old\0new\0` (its new path is kept); binary files count 0 lines. With -z
 * paths are never quoted, so accents, spaces, tabs and newlines in a name come through as written.
 * With "raw", the files come from `--raw -z` instead, with no line counts.
 */
export function parseLog(text        , files                    = "numstat")           {
  const out           = [];
  for (const rec of text.split(RS)) {
    const f = rec.split(US);
    if (f.length < 8 || !/^[0-9a-f]{7,64}$/.test(f[0] )) continue;
    out.push({
      sha: f[0] ,
      parents: f[1] .split(" ").filter(Boolean),
      at: +f[2]  * 1000,
      authoredAt: +f[3]  * 1000,
      author: f[4] ,
      subject: f[5] ,
      body: f[6] .trim(),
      files: (files === "raw" ? rawZ : numstatZ)(f.slice(7).join(US).replace(/^\0\n?/, "")),
    });
  }
  return out;
}

/**
 * The files of one commit's `--raw -z` block, with no line counts: each is `:modes oids status\0path\0`,
 * a rename or copy `:… R100\0old\0new\0` (its new path is kept).
 */
function rawZ(block        )               {
  const files               = [];
  const t = block.split("\0");
  for (let i = 0; i < t.length; i++) {
    const m = t[i] .match(/^:\S+ \S+ \S+ \S+ ([A-Z])/);
    if (!m) continue;
    const step = m[1] === "R" || m[1] === "C" ? 2 : 1;
    const path = t[i + step];
    i += step;
    if (path) files.push({ path, added: 0, deleted: 0 });
  }
  return files;
}

/** The files of one commit's `--numstat -z` block. */
function numstatZ(block        )               {
  const files               = [];
  const t = block.split("\0");
  for (let i = 0; i < t.length; i++) {
    const m = t[i] .match(/^(\d+|-)\t(\d+|-)\t([^]*)$/);
    if (!m) continue;
    let path = m[3] ;
    if (!path) {
      path = t[i + 2] ?? "";
      i += 2;
      // A rename whose new path was cut off: nothing to store.
      if (!path) continue;
    }
    files.push({ path, added: m[1] === "-" ? 0 : +m[1] , deleted: m[2] === "-" ? 0 : +m[2]  });
  }
  return files;
}

/** Each AI product's mark in a Co-Authored-By trailer. */
const TRAILERS                     = [
  [/anthropic\.com|\bclaude\b/i, "claude-code"],
  [/\bcopilot\b/i, "copilot"],
  [/cursor/i, "cursor"],
  [/\bcodex\b|openai\.com/i, "codex"],
  [/\bgemini\b/i, "gemini-cli"],
  [/windsurf|codeium|cascade/i, "windsurf"],
  [/\baider\b/i, "aider"],
];

/**
 * The AI products that co-wrote a commit: named in a Co-Authored-By trailer, Claude Code's
 * "Generated with" footer, or Aider's "(aider)" after the author's name.
 */
export function aiProducts(body        , author = "")           {
  const found = new Set        ();
  for (const m of body.matchAll(/^co-authored-by:(.*)$/gim)) for (const [re, family] of TRAILERS) if (re.test(m[1] )) found.add(family);
  if (/generated with \[?claude code/i.test(body)) found.add("claude-code");
  if (/\(aider\)/i.test(author)) found.add("aider");
  return [...found];
}

/** Whether an AI product co-wrote a commit. */
export const isAI = (body        , author = "")          => aiProducts(body, author).length > 0;

/** The commit a revert undoes ("This reverts commit <sha>."), or null. */
export function revertOf(subject        , body        )                {
  const m = body.match(/this reverts commit ([0-9a-f]{7,64})/i);
  if (m) return m[1] ;
  return /^revert\b/i.test(subject) ? "?" : null;
}

/** A commit that fixes something already shipped: a hotfix or a rollback. */
export const isHotfix = (subject        ) => /\b(hot-?fix|rollback|roll back|roll-back)\b/i.test(subject);

/** A git answer that is neither yes nor no: the command failed for another reason. */
const UNKNOWN = Symbol("unknown");
/** Yes on exit 0, no on exit 1 (git's "not found" / "not an ancestor"), else unknown. */
const yesNo = (r           ) => (r.ok ? true : r.code === 1 ? false : UNKNOWN);

/**
 * The main branch: the configured one, else the remote's default, else the first of main, master,
 * trunk that exists. Null when there is none, or when git fails in a way that can't tell.
 */
export function mainBranch(root        , cfg                               , run         = runGit)                {
  const has = (ref        ) => yesNo(run(root, ["rev-parse", "--verify", "--quiet", ref]));
  // The remote's default branch first: it is what ships, and a local copy of it may be stale.
  const sym = run(root, ["symbolic-ref", "--quiet", "refs/remotes/origin/HEAD"]);
  if (yesNo(sym) === UNKNOWN) return null;
  const origin = sym.ok ? sym.stdout.trim().replace("refs/remotes/origin/", "") : null;
  const names = cfg.mainBranch ? [cfg.mainBranch] : [...new Set([origin, "main", "master", "trunk"].filter((b)              => !!b))];
  for (const b of names) {
    const local = `refs/heads/${b}`;
    const remote = `refs/remotes/origin/${b}`;
    const [l, r] = [has(local), has(remote)];
    if (l === UNKNOWN || r === UNKNOWN) return null;
    // Whichever is ahead: work lands on the remote from another worktree, or locally before a push.
    if (l && r) {
      const ahead = yesNo(run(root, ["merge-base", "--is-ancestor", local, remote]));
      return ahead === UNKNOWN ? null : ahead ? remote : local;
    }
    if (l) return local;
    if (r) return remote;
  }
  return null;
}

/** Where a ref's first-parent chain leaves what is stored: its tip, F, and the chain commits above F. */
                                                                    
/** What is stored of a first-parent chain: its newest commit and the pos of any stored commit. */
                                                                                                              

/**
 * The one rewrite detector (§1's fork point): F is the pos of the newest stored commit still on
 * `ref`'s first-parent chain, and `above` how many chain commits sit above it. F is null when none is
 * (nothing stored yet, or history rewritten below the stored base, within `window` commits). An amend,
 * a force-push and a foxtrot merge (the old tip brought in as a second parent) each fork below the old
 * tip; checking out a branch is never a rewrite, since the chain is `ref`'s. Null when git fails: a
 * failed command is never read as "not on the chain", so nothing is deleted on a failure.
 */
export function forkPoint(root        , ref        , { top, posOf }        , run         = runGit, window = 20_000)              {
  const tipR = run(root, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
  if (!tipR.ok) return null;
  const tip = tipR.stdout.trim();
  if (!top) return { tip, F: null, above: 0 };
  if (tip === top.sha) return { tip, F: top.pos, above: 0 };
  // The chain down to the first commit the old tip can reach: the new commits, then where they start.
  const r = run(root, ["rev-list", "--first-parent", "--parents", tip, `^${top.sha}`]);
  if (!r.ok) return null;
  const lines = r.stdout.split("\n").filter(Boolean);
  const from = lines.length ? lines.at(-1) .split(" ")[1] : tip;
  if (from === undefined) return { tip, F: null, above: 0 };
  const at = posOf(from);
  if (at !== undefined) return { tip, F: at, above: lines.length };
  // It starts on a commit that isn't stored (a side commit): walk its first parents to a stored one.
  const walk = run(root, ["rev-list", "--first-parent", `--max-count=${window}`, from]);
  if (!walk.ok) return null;
  const chain = walk.stdout.split("\n").filter(Boolean);
  const i = chain.findIndex((sha) => posOf(sha) !== undefined);
  return i < 0 ? { tip, F: null, above: 0 } : { tip, F: posOf(chain[i] ) , above: lines.length + i };
}

/** A tag that names a release: v1.2, 1.2.3, release-4. */
const RELEASE_TAG = /^(v|release[-/]?)?\d+(\.\d+)+$|^release[-/]?\d+$/i;

/** A tag as `for-each-ref` gives it: the object it names, the commit an annotated tag points at, its date. */
                                                                                      
/** Every tag, and a hash of them all that changes when one is cut, moved or deleted. */
                                                    

/** The project's tags, read with one `for-each-ref`: the only place Wit reads tags. Null when git fails. */
export function readRefs(root        , run         = runGit)              {
  const r = run(root, ["for-each-ref", "refs/tags", `--format=%(refname:strip=2)${US}%(objectname)${US}%(*objectname)${US}%(creatordate:unix)`]);
  if (!r.ok) return null;
  const tags = r.stdout
    .split("\n")
    .map((l) => l.split(US))
    .filter((f) => f.length === 4)
    .map((f) => ({ name: f[0] , sha: f[1] , peeled: f[2] || null, at: +f[3]  * 1000 }));
  return { tags, hash: createHash("sha1").update(r.stdout).digest("hex") };
}

/** Whether a tag names a release: under a "tag:<glob>" rule, one the glob matches; else one named like a release. */
export function isRelease(name        , cfg                           )          {
  return cfg.deploy.startsWith("tag:") ? globRe(cfg.deploy.slice(4)).test(name) : RELEASE_TAG.test(name);
}

/**
 * Turns "auto" into a deploy rule: release tags when the project has at least two (each tag is a
 * release), else each change landing on the main branch. A rule set in wit.json is kept as is.
 */
export function resolveDeploy                                     (cfg   , tagRefs                             )    {
  return cfg.deploy === "auto" ? { ...cfg, deploy: autoDeploy(tagRefs), deployDetected: true } : cfg;
}

/** The rule "auto" stands for: the commonest naming of the release tags when there are at least two, else "main". */
function autoDeploy(tagRefs                             )         {
  const tags = tagRefs.map((t) => t.name).filter((t) => RELEASE_TAG.test(t));
  if (tags.length < 2) return "main";
  const v = tags.filter((t) => /^v/i.test(t)).length;
  const rel = tags.filter((t) => /^release/i.test(t)).length;
  return `tag:${v >= tags.length / 2 ? "v*" : rel >= tags.length / 2 ? "release*" : "[0-9]*"}`;
}

/**
 * The deploy rule for a refresh: from its one tag read, or, when that read failed, the rule already in
 * use (a failed read is not "no tags"). A rule set in wit.json always wins.
 */
export function deployFor(base           , refs             , prev                       )            {
  if (refs) return resolveDeploy(base, refs.tags);
  if (base.deploy === "auto" && prev) return { ...base, deploy: prev.deploy, deployDetected: prev.deployDetected };
  return resolveDeploy(base, []);
}

/** The commits a landed merge brought in: walking its other parents until the main line; none for any other commit. */
export function broughtIn(c        , bySha                     , landed             )           {
  const out           = [];
  const seen = new Set        ();
  const stack = c.parents.slice(1);
  while (stack.length) {
    const sha = stack.pop() ;
    if (seen.has(sha) || landed.has(sha)) continue;
    seen.add(sha);
    const p = bySha.get(sha);
    if (!p) continue;
    out.push(p);
    stack.push(...p.parents);
  }
  return out;
}

/**
 * When the work in a landed commit started: for a merge, the earliest author time among the
 * commits it brought in; else its own author time.
 */
export function leadFrom(c        , bySha                     , landed             )         {
  return Math.min(c.authoredAt, ...broughtIn(c, bySha, landed).map((p) => p.authoredAt));
}

const MAX_COMMITS = "20000";

/** Meta key set once paths are read with -z: a store read before that is read again from the start. */
const PATHS_Z = "git:paths-z";
/** Meta key set once a landed merge's files are stored (merge_files): a store read before that is read again from the start. */
const MERGE_FILES = "git:merge-files";
/** Meta key holding the hash of the tags last stored. */
const REFS = "git:refs";
/** Set once the deploys were made with their commits (FLOW-15). */
const DEPLOY_COMMITS = "git:deployCommits";

/** What ingest writes that History's overlay reads: a change to either raises overlay:seq in the same transaction. */
const REFS_ROWS = ["tags", "deploys"]         ;

/** A git read that failed part-way through a write: the write is rolled back and nothing changes. */
class GitFailed extends Error {}

                                                          

/**
 * Reads new commits on the main branch, the tags, and the deploys git makes of them. Returns how
 * many commits it read. Without git or a main branch it does nothing. A git read that fails reads
 * nothing and changes nothing: a failure is never taken for "history was rewritten" or "no commits".
 * Tags are read before anything else, so a tag cut on a commit already read is still recorded.
 */
export function ingestGit(db              , root        , config           , opts                = {})         {
  const run = opts.run ?? runGit;
  const refs = opts.refs === undefined ? readRefs(root, run) : opts.refs;
  if (!refs) return 0;
  const cfg = resolveDeploy(config, refs.tags);
  const main = mainBranch(root, cfg, run);
  if (!main) return 0;
  const tip = run(root, ["rev-parse", main]);
  if (!tip.ok) return 0;
  // Its bare name, for analysis that matches CI runs to it without running git.
  setMeta(db, MAIN_BRANCH_KEY, main.replace(/^refs\/(heads|remotes\/origin)\//, ""));
  const head = tip.stdout.trim();
  // Paths stored before they were read with -z may be quoted: read everything again, once.
  // So are a landed merge's files, stored from 2.13.
  const last = getMeta(db, PATHS_Z) && getMeta(db, MERGE_FILES) ? getMeta(db, "git:head") : null;
  if (last === head) {
    // A store read before deploy_commits existed (FLOW-15) has none: its deploys are made again once.
    if (getMeta(db, REFS) === refs.hash && getMeta(db, "git:deploy") === cfg.deploy && getMeta(db, DEPLOY_COMMITS) === "1") return 0;
    return write(db, () => overlaid(db, REFS_ROWS, () => (storeRefs(db, root, cfg, refs, run), 0)));
  }
  // Read only what's new, unless history was rewritten: only exit 1 means "no longer an ancestor".
  let known = false;
  if (last) {
    const anc = run(root, ["merge-base", "--is-ancestor", last, head]);
    if (!anc.ok && anc.code !== 1) return 0;
    known = anc.ok;
  }
  const h = readHistory(root, known ? `${last}..${head}` : head, run);
  if (!h) return 0;
  return write(db, () => overlaid(db, REFS_ROWS, () => {
    if (!known) {
      db.exec("delete from commits; delete from commit_files; delete from merge_files; delete from deploys where source = 'git'");
    }
    storeHistory(db, h);
    // The commits a rewrite left behind take their task links with them (collect/tasklink.ts).
    if (!known) pruneLinks(db);
    storeRefs(db, root, cfg, refs, run);
    setMeta(db, "git:head", head);
    setMeta(db, PATHS_Z, "1");
    setMeta(db, MERGE_FILES, "1");
    // Zeros from a partial clone stay flagged until a counted read of the whole history replaces them.
    if (!h.counted) setMeta(db, LINES_KEY, "not counted");
    else if (!last) db.prepare("delete from meta where key = ?").run(LINES_KEY);
    return h.commits.length;
  }));
}

/** A range of history as git gives it: its commits, the ones on the first-parent line, and whether their lines were counted. */
                                                                                   

/** The flags every machine-read `git log` passes (ingest's and History's alike), so no config changes what it prints. */
export const MACHINE_LOG                    = ["--no-color", "--no-decorate", "--no-notes", "--no-show-signature", "--no-ext-diff", "--no-textconv"];
const LOG = ["log", "-z", ...MACHINE_LOG, `--max-count=${MAX_COMMITS}`, `--format=${LOG_FORMAT}`];

/**
 * Reads a range of history (`a..b`, or everything up to `b`) with its files and line counts. In a
 * partial clone without the old file contents lines can't be counted (no fetching), so the files are
 * read alone, with exact renames only. Null when a read fails, a count that fails anywhere else included.
 */
export function readHistory(root        , range        , run        )                 {
  let log = run(root, [...LOG, "--numstat", range]);
  const counted = log.ok;
  if (!counted) {
    if (!partialClone(root, run)) return null;
    log = run(root, [...LOG, "--raw", "--no-abbrev", "-M100%", range]);
  }
  const chain = run(root, ["rev-list", "--first-parent", `--max-count=${MAX_COMMITS}`, range]);
  if (!log.ok || !chain.ok) return null;
  return { commits: parseLog(log.stdout, counted ? "numstat" : "raw"), landed: new Set(chain.stdout.split("\n").filter(Boolean)), counted };
}

/**
 * Stores a history's commits and their files: which landed, who co-wrote them, what they revert, and each
 * landed one's lead time; and each landed merge's files, the paths of the side commits it brought in (git
 * lists none for a merge), so work that lands by a merge links to it (collect/tasklink.ts).
 */
function storeHistory(db              , { commits, landed }         )       {
  const bySha = new Map(commits.map((c) => [c.sha, c]));
  const put = stmt(db, `insert or replace into commits (sha, at, authored_at, author, subject, ai, is_merge, revert_of, landed, lead_from, added, deleted, files, products, tests)
    values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const putFile = stmt(db, "insert or replace into commit_files (sha, path, added, deleted) values (?, ?, ?, ?)");
  const putMerged = stmt(db, "insert or replace into merge_files (sha, path) values (?, ?)");
  for (const c of commits) {
    const isLanded = landed.has(c.sha);
    const by = aiProducts(c.body, c.author);
    put.run(
      c.sha, c.at, c.authoredAt, c.author, c.subject.slice(0, 200), by.length ? 1 : 0,
      c.parents.length > 1 ? 1 : 0, revertOf(c.subject, c.body), isLanded ? 1 : 0,
      isLanded ? leadFrom(c, bySha, landed) : null,
      c.files.reduce((s, f) => s + f.added, 0), c.files.reduce((s, f) => s + f.deleted, 0), c.files.length,
      by.join(","), c.files.some((f) => isTestFile(f.path)) ? 1 : 0,
    );
    for (const f of c.files) putFile.run(c.sha, f.path, f.added, f.deleted);
    if (isLanded && c.parents.length > 1) for (const path of new Set(broughtIn(c, bySha, landed).flatMap((p) => p.files.map((f) => f.path)))) putMerged.run(c.sha, path);
  }
}

/**
 * Whether the checkout is a partial clone: a promisor remote, named by `extensions.partialclone` or a
 * `remote.<name>.promisor` set to true. False when there is none, or when the config can't be read.
 */
export function partialClone(root        , run        )          {
  const r = run(root, ["config", "--get-regexp", "^(extensions\\.partialclone|remote\\..*\\.promisor)$"]);
  if (!r.ok) return false;
  return r.stdout.split("\n").some((l) => /^extensions\.partialclone \S/.test(l) || /^remote\..*\.promisor( (true|yes|on|1))?$/i.test(l));
}

/** Runs `fn` in one write transaction; a failed git read inside rolls it back and reads as nothing done. */
function write(db              , fn              )         {
  db.exec("begin immediate");
  try {
    const n = fn();
    db.exec("commit");
    return n;
  } catch (e) {
    db.exec("rollback");
    if (e instanceof GitFailed) return 0;
    throw e;
  }
}

/** Stores what comes from the refs: the tags just read (replacing the old set), the deploys, and what was stored. */
function storeRefs(db              , root        , cfg           , refs      , run        )       {
  db.exec("delete from tags");
  const put = stmt(db, "insert or replace into tags (name, sha, peeled_sha, at) values (?, ?, ?, ?)");
  for (const t of refs.tags) put.run(t.name, t.sha, t.peeled, t.at);
  gitDeploys(db, root, cfg, run);
  setMeta(db, "git:deploy", cfg.deploy);
  setMeta(db, DEPLOY_COMMITS, "1");
  setMeta(db, REFS, refs.hash);
}

/**
 * Remakes the deploys that come from git: each landed commit ("main") or the stored tags matching
 * the rule ("tag:…"), each with the median lead time of the commits it shipped. Takes a resolved rule.
 */
export function gitDeploys(db              , root        , cfg           , run         = runGit)       {
  db.exec("delete from deploys where source = 'git'; delete from deploy_commits where deploy_id not in (select id from deploys)");
  const put = stmt(db, "insert or replace into deploys (id, at, source, sha, status, lead_ms) values (?, ?, 'git', ?, 'success', ?)");
  if (cfg.deploy === "main") {
    db.exec(`insert or replace into deploys (id, at, source, sha, status, lead_ms)
      select 'git:' || sha, at, 'git', sha, 'success', max(0, at - lead_from) from commits where landed = 1;
      insert or replace into deploy_commits (deploy_id, sha) select 'git:' || sha, sha from commits where landed = 1`);
    return;
  }
  if (!cfg.deploy.startsWith("tag:")) return;
  const re = globRe(cfg.deploy.slice(4));
  const tags = (stmt(db, "select name, coalesce(peeled_sha, sha) as sha, at from tags order by at, name").all()                                               )
    .filter((t) => re.test(t.name));
  const authored = stmt(db, "select authored_at from commits where sha = ?");
  const own = stmt(db, "insert or replace into deploy_commits (deploy_id, sha) values (?, ?)");
  let prev                = null;
  for (const t of tags) {
    const r = run(root, ["rev-list", prev ? `${prev}..${t.sha}` : t.sha]);
    if (!r.ok) throw new GitFailed(`git rev-list ${t.name}`);
    const shas = r.stdout.split("\n").filter(Boolean);
    for (const s of shas) own.run(`tag:${t.name}`, s);
    const leads = shas
      .map((s) => (authored.get(s)                                       )?.authored_at)
      .filter((a)              => typeof a === "number")
      .map((a) => Math.max(0, t.at - a))
      .sort((a, b) => a - b);
    put.run(`tag:${t.name}`, t.at, t.sha, leads.length ? leads[Math.floor((leads.length - 1) / 2)]  : null);
    prev = t.sha;
  }
}
