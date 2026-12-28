/**
 * GitHub Actions workflows (CODE-31): each job by id, its steps by ordinal and its `needs:` edges, read
 * through the YAML-subset reader (`openapi-yaml.ts`). Pure, linear and never throwing.
 *
 * - A workflow is a file whose first document's root mapping has an `on:` key and a `jobs:` mapping. So
 *   an action's `action.yml` (`runs.steps`), CircleCI, Azure Pipelines and GitLab CI files, and a `jobs:`
 *   mapping nested under another key, have no jobs.
 * - A job is a key of `jobs:` whose value is a mapping and whose id is GitHub's: a letter or `_`, then
 *   letters, digits, `-` and `_`, at most 100 characters.
 * - Its steps are the mappings of its `steps:` sequence, numbered from 1, each with its `id:` when that
 *   is an id of the same form. A job that calls a reusable workflow (`uses:`) has none.
 * - Its `needs:`, a string or a list, gives each edge once, in order, to a job the workflow defines other
 *   than itself.
 * - Only ids, ordinals, edges and whether a job calls a reusable workflow are kept: never a value, a
 *   `uses:` reference, a display name, a `run:` script or anything under `env:`, `with:` or `secrets:`.
 *
 * The match keys are `job <id>`, `step <job> <ordinal>` and `needs <job> <job>`; the job's key serves
 * its eid (§5: hash(workflow lineage, job id), display key `<workflow path>#<job>`).
 */
                                                
import { readYaml,            } from "./openapi-yaml.js";

                                                      
                                                                                        

const ID = /^[A-Za-z_][A-Za-z0-9_-]{0,99}$/;
const isId = (v       )              => typeof v === "string" && ID.test(v);

/** A job's steps: the mappings of its `steps:` sequence, numbered from 1. */
function stepsOf(steps       , work      )           {
  const out           = [];
  if (!Array.isArray(steps)) return out;
  for (const s of steps) {
    work.n++;
    if (!(s instanceof Map)) continue;
    const id = s.get("id") ?? null;
    out.push(isId(id) ? { ordinal: out.length + 1, id } : { ordinal: out.length + 1 });
  }
  return out;
}

/** A job's `needs:` edges: each named job the workflow defines, once, in order, never the job itself. */
function needsOf(job        , needs       , defined             , work      )           {
  const seen = new Set        ();
  for (const n of typeof needs === "string" ? [needs] : Array.isArray(needs) ? needs : []) {
    work.n++;
    if (typeof n === "string" && n !== job && defined.has(n)) seen.add(n);
  }
  return [...seen];
}

/** The jobs of a parsed document, in the order written: none unless it is a workflow. */
export function workflowJobs(doc       , work       = { n: 0 })          {
  if (!(doc instanceof Map) || !doc.has("on")) return [];
  const jobs = doc.get("jobs");
  if (!(jobs instanceof Map)) return [];
  const found                                 = [];
  for (const [id, job] of jobs) {
    work.n++;
    if (isId(id) && job instanceof Map) found.push([id, job]);
  }
  const defined = new Set(found.map(([id]) => id));
  return found.map(([id, job]) => {
    const reusable = typeof job.get("uses") === "string";
    return { id, reusable, steps: reusable ? [] : stepsOf(job.get("steps") ?? null, work), needs: needsOf(id, job.get("needs") ?? null, defined, work) };
  });
}

/** The jobs in a workflow file's text (its first document). */
export function actionsJobs(text        , work       = { n: 0 })          {
  return workflowJobs(readYaml(text, work), work);
}

/** The match keys of a workflow's jobs: `job <id>`, then each `step <job> <ordinal>` and `needs <job> <job>`. */
export function actionsKeys(jobs         )           {
  return jobs.flatMap((j) => [`job ${j.id}`, ...j.steps.map((s) => `step ${j.id} ${s.ordinal}`), ...j.needs.map((n) => `needs ${j.id} ${n}`)]);
}
