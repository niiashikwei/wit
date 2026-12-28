/**
 * The layout universe (plan §0; ARCH-11, DATA-15), defined once for Now's Map and History's layout: a path is in
 * it when a language the scanner reads or a path class Wit knows names it, and it is not excluded (dependencies,
 * build output, bundles and minified files), generated (the known ones, lockfiles among them, and `.gitattributes`
 * linguist-generated files through `generated`) or a lockfile. Path classes are the inputs whose readers come in
 * later releases (API's OpenAPI; Data's SQL, Prisma, migrations folders, Liquibase and Drizzle; Infra's
 * Dockerfiles, workflows, compose, Terraform, Helm and Kustomize), all matched now so no reader's release moves
 * the Map. Kubernetes manifests are told by their content, not their path, so they are not a class here. Pure.
 */
import { excludedPath } from "../../core/code.js";
import { languageOf } from "./languages.js";

/** Dependencies, build output, bundles and generated files: one rule, in core/code.ts, for Now, History and the Map. */
export { excludedPath };

/** A path class, the summary section its files are counted in, and the release whose reader reads its files (null: none, "by file" only). */
                                                                                                   

/** Any other `*.lock` file: a lockfile Wit doesn't name (the named ones are in quality.ts's GENERATED, which excludedPath applies). */
const LOCKFILE = /(^|\/)[^/]+\.lock$/;

/**
 * Liquibase's changelogs by their path. An XML `*changelog*` file anywhere but a dotfile (Liquibase's own
 * `example-changelog.xml` sits at the root; release notes' tools don't write XML). A YAML one only as a
 * `db.changelog*` (`dbchangelog*`, `db-changelog*`) file, or a `changelog*` file in a `db`, `database` or `liquibase`
 * folder: a bare `changelog.yml` elsewhere is more often release notes' configuration (`.changelog.yml`,
 * `cliff/changelog.yml`, a workflow's `update-changelog.yaml`) than Liquibase's.
 */
const LIQUIBASE = /(^|\/)(?!\.)[^/]*changelog[^/]*\.xml$|(^|\/)db[.-]?changelog[^/]*\.ya?ml$|(^|\/)(db|database|liquibase)\/([^/]+\/)*changelog[^/]*\.ya?ml$/i;

/**
 * Each class's matcher over the repo-relative path, in order: the first that matches names it. A workflow is first, so
 * a workflow named like another class's file (`db.changelog.yml`, `openapi.yml`) is a workflow, as History's Infra counts it.
 */
const CLASSES                        = [
  [/(^|\/)\.github\/workflows\/[^/]+\.ya?ml$/, { name: "workflows", section: "infra", reader: "2.15" }],
  [/(^|\/)openapi\.[^/]+$/i, { name: "openapi", section: "api", reader: "2.14" }],
  [/\.sql$/i, { name: "sql", section: "data", reader: "2.14" }],
  [/(^|\/)schema\.prisma$/, { name: "prisma", section: "data", reader: "2.14" }],
  [/(^|\/)(migrations?|alembic\/versions)\//, { name: "migrations", section: "data", reader: "2.14" }],
  [LIQUIBASE, { name: "liquibase", section: "data", reader: "2.14" }],
  [/(^|\/)_journal\.json$/, { name: "drizzle", section: "data", reader: "2.14" }],
  [/(^|\/)Dockerfile[^/]*$|\.Dockerfile$/, { name: "dockerfile", section: "infra", reader: "2.15" }],
  [/(^|\/)(docker-)?compose([.-][^/]*)?\.ya?ml$/, { name: "compose", section: "infra", reader: "2.15" }],
  [/\.tf$/, { name: "terraform", section: "infra", reader: "2.15" }],
  [/(^|\/)Chart\.ya?ml$|(^|\/)charts\/[^/]+\/templates\//, { name: "helm", section: "infra", reader: null }],
  [/(^|\/)kustomization\.ya?ml$/i, { name: "kustomize", section: "infra", reader: null }],
];
/** Every path class's name. */
export const PATH_CLASSES                    = CLASSES.map(([, c]) => c.name);

/** The path class a path belongs to (with its summary section), or null. */
export function pathClassOf(path        )                   {
  return CLASSES.find(([re]) => re.test(path))?.[1] ?? null;
}

/** The release Wit is: a path class's files are read once its reader's release is this one or earlier. */
export const RELEASE = "2.15";

/** Whether a class's reader has shipped by RELEASE. */
export const released = (c           )          => c.reader !== null && Number(c.reader.split(".")[1]) <= Number(RELEASE.split(".")[1]);

/** Whether a path is in the universe (see the header); `generated` adds the project's own generated files. */
export function inUniverse(path        , generated                            = () => false)          {
  return (languageOf(path) !== null || pathClassOf(path) !== null) && !excludedPath(path) && !LOCKFILE.test(path) && !generated(path);
}
