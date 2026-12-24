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

/** A path class and the summary section its files are counted in. */
                                                                            

/** Any other `*.lock` file: a lockfile Wit doesn't name (the named ones are in quality.ts's GENERATED, which excludedPath applies). */
const LOCKFILE = /(^|\/)[^/]+\.lock$/;

/** Each class's matcher over the repo-relative path, in order: the first that matches names it. */
const CLASSES                        = [
  [/(^|\/)openapi\.[^/]+$/i, { name: "openapi", section: "api" }],
  [/\.sql$/i, { name: "sql", section: "data" }],
  [/(^|\/)schema\.prisma$/, { name: "prisma", section: "data" }],
  [/(^|\/)(migrations?|alembic\/versions)\//, { name: "migrations", section: "data" }],
  [/(^|\/)[^/]*changelog[^/]*\.(xml|ya?ml)$/i, { name: "liquibase", section: "data" }],
  [/(^|\/)_journal\.json$/, { name: "drizzle", section: "data" }],
  [/(^|\/)Dockerfile[^/]*$/, { name: "dockerfile", section: "infra" }],
  [/(^|\/)\.github\/workflows\/[^/]+\.ya?ml$/, { name: "workflows", section: "infra" }],
  [/(^|\/)(docker-)?compose([.-][^/]*)?\.ya?ml$/, { name: "compose", section: "infra" }],
  [/\.tf$/, { name: "terraform", section: "infra" }],
  [/(^|\/)Chart\.ya?ml$|(^|\/)charts\/[^/]+\/templates\//, { name: "helm", section: "infra" }],
  [/(^|\/)kustomization\.ya?ml$/i, { name: "kustomize", section: "infra" }],
];
/** Every path class's name. */
export const PATH_CLASSES                    = CLASSES.map(([, c]) => c.name);

/** The path class a path belongs to (with its summary section), or null. */
export function pathClassOf(path        )                   {
  return CLASSES.find(([re]) => re.test(path))?.[1] ?? null;
}

/** Whether a path is in the universe (see the header); `generated` adds the project's own generated files. */
export function inUniverse(path        , generated                            = () => false)          {
  return (languageOf(path) !== null || pathClassOf(path) !== null) && !excludedPath(path) && !LOCKFILE.test(path) && !generated(path);
}
