/**
 * The Dockerfile stage reader (CODE-32, plan §5 Detectors): a Dockerfile read as its build stages and the
 * `FROM` edges between them, keyed `stage <name>` or `stage #<ordinal>` and `from <stage> <stage>`.
 *
 * - Each `FROM [--flag…] <image> [AS <name>]` instruction (as `dockerfile-lines.ts` reads them, so never one
 *   in a comment, a heredoc body or a continued line) is a stage, numbered from 0. Its name is its `AS` name
 *   lowercased, as Docker names stages, when that is a valid stage name (a letter, then letters, digits,
 *   `_`, `.` and `-`) that no earlier stage holds; otherwise the stage goes by its ordinal. A `FROM` with no
 *   image is no stage.
 * - A stage's `FROM` is an edge to an earlier stage when its image, matched without case, is that stage's
 *   name, as BuildKit resolves it; any other image (a later stage's name or its own, one with a tag or
 *   digest, an ordinal, an `${ARG}`, whose default is never resolved) is the stage's image. So
 *   `COPY --from=` and `RUN --mount=from=`, dependencies but not this edge, are never read.
 * - It keeps only names, ordinals, lines and images, an image's `${…:-default}` cut to `${…}` and one with
 *   `://`, or a quote, backslash or backtick in a default, dropped: never an `ARG` default, an `ENV` value, a
 *   command, a URL with userinfo or a secret.
 *
 * Each stage gives the sim's entity (`test/sim/infra.ts`): kind `docker-stage`, eid
 * `docker:<path>#<name or #ordinal>` (§5 hashes the file's lineage in place of the path), attrs `from`
 * (the earlier stage's eid) or `image`. Pure, linear in the input and never throwing.
 */
import type { Work } from "../code/tokenize.ts";
import { isBlank, readInstructions } from "./dockerfile-lines.ts";

/** A stage: `from` is the ordinal of the earlier stage its FROM names, else null and `image` is what it names. */
export type DockerStage = { ordinal: number; name: string | null; line: number; from: number | null; image: string | null };
export type DockerfileRead = { stages: DockerStage[] };
export type DockerStageEntity = { id: string; kind: "docker-stage"; name: string; attrs: { from: string } | { image: string | null } };

const STAGE_NAME = /^[a-z][a-z0-9_.-]*$/;
/** What can quote or escape a `}` in a default. */
const QUOTING = new Set(["\\", '"', "'", "`"]);
const isNameChar = (c: string) => /[A-Za-z0-9_]/.test(c);

/** `s` split on blanks, as BuildKit splits a FROM's arguments. */
function words(s: string, work: Work): string[] {
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i <= s.length; i++) {
    work.n++;
    if (i < s.length && !isBlank(s.charCodeAt(i))) continue;
    if (i > start) out.push(s.slice(start, i));
    start = i + 1;
  }
  return out;
}

/**
 * The image as kept: each `${NAME…}` cut to `${NAME}`, so no inline default or alternative survives; null when
 * it holds a URL, or when a cut default holds a quote, backslash or backtick, which could hide the `}` that ends
 * it and leave the default's tail in the image.
 */
function keptImage(image: string, work: Work): string | null {
  if (image.includes("://")) return null;
  let out = "";
  let i = 0;
  while (i < image.length) {
    work.n++;
    if (!image.startsWith("${", i)) {
      out += image[i++];
      continue;
    }
    let j = i + 2;
    while (j < image.length && isNameChar(image[j]!)) (work.n++, j++);
    out += `\${${image.slice(i + 2, j)}}`;
    for (let depth = 1; j < image.length && depth > 0; j++) {
      work.n++;
      if (QUOTING.has(image[j]!)) return null;
      if (image.startsWith("${", j)) (depth++, j++);
      else if (image[j] === "}") depth--;
    }
    i = j;
  }
  return out;
}

/** A Dockerfile's stages, in order. */
export function readDockerfile(text: string, opts: { work?: Work } = {}): DockerfileRead {
  const work = opts.work ?? { n: 0 };
  const stages: DockerStage[] = [];
  if (typeof text !== "string") return { stages };
  const byName = new Map<string, number>();
  for (const ins of readInstructions(text, work)) {
    if (ins.keyword !== "FROM") continue;
    const w = words(ins.args, work);
    let i = 0;
    while (i < w.length && w[i]!.startsWith("--")) if (w[i++] === "--") break;
    const image = w[i];
    if (image === undefined) continue;
    const asName = w[i + 1]?.toLowerCase() === "as" ? w[i + 2]?.toLowerCase() : undefined;
    const name = asName !== undefined && STAGE_NAME.test(asName) && !byName.has(asName) ? asName : null;
    const from = byName.get(image.toLowerCase()) ?? null;
    stages.push({ ordinal: stages.length, name, line: ins.line, from, image: from === null ? keptImage(image, work) : null });
    if (name !== null) byName.set(name, stages.length - 1);
  }
  return { stages };
}

/** A stage's key: its name, or `#<ordinal>`. */
const keyOf = (s: DockerStage) => s.name ?? `#${s.ordinal}`;

/** The match keys: `stage <key>` for each stage, followed by `from <key> <key>` when its FROM names an earlier stage. */
export function dockerfileKeys(d: DockerfileRead): string[] {
  const out: string[] = [];
  for (const s of d.stages) {
    out.push(`stage ${keyOf(s)}`);
    if (s.from !== null) out.push(`from ${keyOf(s)} ${keyOf(d.stages[s.from]!)}`);
  }
  return out;
}

/** The stages as the sim's `docker-stage` entities of the Dockerfile at `path`. */
export function dockerStageEntities(path: string, d: DockerfileRead): DockerStageEntity[] {
  const id = (s: DockerStage) => `docker:${path}#${keyOf(s)}`;
  return d.stages.map((s) => ({ id: id(s), kind: "docker-stage", name: keyOf(s), attrs: s.from === null ? { image: s.image } : { from: id(d.stages[s.from]!) } }));
}
