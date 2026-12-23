/**
 * The Map's universe (ARCH-11), defined once: a path is in it when a language the scanner reads or a
 * path class Wit knows names it, and it is not excluded (dependencies, build output, bundles and
 * minified files), generated (the known ones, lockfiles among them, and `.gitattributes`
 * linguist-generated files through `generated`) or a lockfile. Path classes are the inputs whose
 * readers come in later releases (SQL, Prisma, Dockerfiles, workflows, compose, OpenAPI, Liquibase,
 * Drizzle, Terraform, Helm and Kustomize), all matched from 2.12 so no reader's release moves the
 * Map. Kubernetes manifests are told by their content, not their path, so they are not a class here.
 * Pure.
 */
import { GENERATED } from "../quality.ts";
import { languageOf } from "./languages.ts";

/** Dependencies, build output and bundles, on top of the generated files quality.ts knows. */
const EXCLUDED = /(^|\/)(node_modules|vendor|vendors|third[_-]party|bower_components|Pods|\.venv|venv|site-packages|dist|build|out|target|coverage|\.next|\.nuxt|\.git)\/|[.-]min\.(js|css)$|\.bundle\.js$/;
export const excludedPath = (path: string) => EXCLUDED.test(path) || GENERATED.test(path);

/** Any other `*.lock` file: a lockfile Wit doesn't name (the named ones are in quality.ts's GENERATED, which excludedPath applies). */
const LOCKFILE = /(^|\/)[^/]+\.lock$/;

/** Each path class and what matches it, tried in order: by the whole path, or by the file's name. */
const CLASSES: [string, RegExp][] = [
  ["workflow", /(^|\/)\.github\/workflows\/[^/]+\.ya?ml$/],
  ["dockerfile", /(^|\/)Dockerfile[^/]*$/],
  ["sql", /\.sql$/i],
  ["prisma", /(^|\/)schema\.prisma$/],
  ["compose", /(^|\/)(docker-)?compose[^/]*\.ya?ml$/],
  ["openapi", /(^|\/)openapi\.(ya?ml|json)$/],
  ["liquibase", /(^|\/)([^/]*[._-])?changelog[^/]*\.(xml|ya?ml)$/],
  ["drizzle", /(^|\/)_journal\.json$/],
  ["terraform", /\.tf$/],
  ["helm", /(^|\/)Chart\.ya?ml$/],
  ["kustomize", /(^|\/)kustomization\.ya?ml$/],
];
export const PATH_CLASSES: readonly string[] = CLASSES.map(([c]) => c);

/** The path class a path belongs to, or null. */
export function pathClassOf(path: string): string | null {
  return CLASSES.find(([, re]) => re.test(path))?.[0] ?? null;
}

/** Whether the Map draws a path (see the header); `generated` adds the project's own generated files. */
export function inUniverse(path: string, generated: (path: string) => boolean = () => false): boolean {
  return (languageOf(path) !== null || pathClassOf(path) !== null) && !excludedPath(path) && !LOCKFILE.test(path) && !generated(path);
}
