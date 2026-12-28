// The Dockerfile line reader (CODE-32, plan §5 Detectors): a Dockerfile read as its build stages, each by
// its `AS` name (lowercased, as Docker names it) or its ordinal from 0, with its `FROM` edge to an earlier
// stage; a `FROM` of an image, even one named like a later stage, is no edge. The reader follows BuildKit's
// parser directives, continuations, comments and heredocs, so a `FROM` in a comment, a heredoc body or a
// continued line is none, nor are `COPY --from=` and `RUN --mount=from=`. It is pure, linear and never
// throws, and keeps only names, ordinals, lines and images: never an ARG default, an ENV value or a secret.
// Its accuracy is the sealed `dockerfile` corpus's, judged by the one gate (`build/accuracy.ts`).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { accuracyGate, type CorpusExpect, scoreCorpus } from "../build/accuracy.ts";
import { dockerfileKeys, dockerStageEntities, readDockerfile } from "../src/analyze/detectors/dockerfile.ts";
import { type InfraInput, infraEntities, renderInfra } from "./sim/infra.ts";

const keys = (text: string) => dockerfileKeys(readDockerfile(text));

const GOLDEN = `# syntax=docker/dockerfile:1
ARG BASE=node:20
FROM --platform=$BUILDPLATFORM \${BASE} AS deps
RUN --mount=type=cache,target=/root/.npm npm ci
FROM deps AS build
COPY . .
RUN npm run build
FROM nginx:1.27-alpine
COPY --from=build /app/dist /usr/share/nginx/html
FROM build AS test
RUN npm test
`;

// @req CODE-32
test("a golden Dockerfile reads as its stages, by name or ordinal, each with its line and either its FROM edge to an earlier stage or its image", () => {
  assert.deepEqual(readDockerfile(GOLDEN), {
    stages: [
      { ordinal: 0, name: "deps", line: 3, from: null, image: "${BASE}" },
      { ordinal: 1, name: "build", line: 5, from: 0, image: null },
      { ordinal: 2, name: null, line: 8, from: null, image: "nginx:1.27-alpine" },
      { ordinal: 3, name: "test", line: 10, from: 1, image: null },
    ],
  });
  assert.deepEqual(keys(GOLDEN), ["stage deps", "stage build", "from build deps", "stage #2", "stage test", "from test build"]);
});

// @req CODE-32
test("each stage gives the sim's docker-stage entity: eid docker:<path>#<name or #ordinal>, attrs from (the earlier stage's eid) or image", () => {
  assert.deepEqual(dockerStageEntities("web/Dockerfile", readDockerfile(GOLDEN)), [
    { id: "docker:web/Dockerfile#deps", kind: "docker-stage", name: "deps", attrs: { image: "${BASE}" } },
    { id: "docker:web/Dockerfile#build", kind: "docker-stage", name: "build", attrs: { from: "docker:web/Dockerfile#deps" } },
    { id: "docker:web/Dockerfile##2", kind: "docker-stage", name: "#2", attrs: { image: "nginx:1.27-alpine" } },
    { id: "docker:web/Dockerfile#test", kind: "docker-stage", name: "test", attrs: { from: "docker:web/Dockerfile#build" } },
  ]);
  assert.deepEqual(dockerStageEntities("Dockerfile", readDockerfile("")), []);
  const sim: InfraInput = { kind: "dockerfile", stages: [{ name: "Base", from: "node:20" }, { from: "BASE" }, { name: "Final", from: "base" }, { name: "run", from: "gcr.io/distroless/nodejs20" }], secret: "planted-arg" };
  const path = "ops/Dockerfile.prod";
  assert.deepEqual(dockerStageEntities(path, readDockerfile(renderInfra(path, sim))), infraEntities(path, sim), "the sim's text reads as the sim's entities, a mixed-case name by the lowercased eid Docker gives it");
});

// @req CODE-32
test("names: instructions and AS match without case and a name is kept lowercased; an invalid or taken name leaves the stage to its ordinal, and a FROM with no image is no stage", () => {
  const text = `from node:20 as Build
From nginx As Serve
FROM BUILD AS Test
FROM alpine AS 2fast
FROM alpine AS has_$dollar
FROM alpine AS build
FROM build AS dup-child
FROM
FROM --platform=linux/amd64
FROM alpine AS
FROM alpine:3 AS ok extra words
FROM alpine:3 ASX nope
FROM alpine AS a.b_c-9
`;
  assert.deepEqual(keys(text), [
    "stage build",
    "stage serve",
    "stage test",
    "from test build",
    "stage #3",
    "stage #4",
    "stage #5",
    "stage dup-child",
    "from dup-child build",
    "stage #7",
    "stage ok",
    "stage #9",
    "stage a.b_c-9",
  ]);
  assert.deepEqual(
    readDockerfile(text).stages.map((s) => s.image),
    [
      "node:20",
      "nginx",
      null,
      "alpine",
      "alpine",
      "alpine",
      null,
      "alpine",
      "alpine:3",
      "alpine:3",
      "alpine",
    ],
  );
});

// @req CODE-32
test("a FROM is an edge only to an earlier stage by name: a later stage's name, its own name, a tag or digest, an ordinal and an ARG are images", () => {
  const text = `ARG BASE=deps
FROM node:20 AS deps
FROM base AS app
FROM debian AS base
FROM ubuntu AS ubuntu
FROM ubuntu AS tools
FROM deps:latest AS tagged
FROM deps@sha256:abc AS digest
FROM 0 AS by-ordinal
FROM $BASE AS dollar
FROM \${BASE} AS braced
FROM \${BASE:-deps} AS inline
FROM DePs AS cased
`;
  assert.deepEqual(keys(text), [
    "stage deps",
    "stage app",
    "stage base",
    "stage ubuntu",
    "stage tools",
    "from tools ubuntu",
    "stage tagged",
    "stage digest",
    "stage by-ordinal",
    "stage dollar",
    "stage braced",
    "stage inline",
    "stage cased",
    "from cased deps",
  ]);
  assert.deepEqual(
    readDockerfile(text).stages.map((s) => s.image),
    ["node:20", "base", "debian", "ubuntu", null, "deps:latest", "deps@sha256:abc", "0", "$BASE", "${BASE}", "${BASE}", null],
  );
});

// @req CODE-32
test("lookalikes give no stage and no edge: FROM in comments, COPY --from and RUN --mount=from, --platform flags, ARGs and ENV, labels, CMD and SQL in a RUN", () => {
  const text = `# FROM node AS commented
    # FROM node AS indented
#FROM node AS tight
ARG builder
ARG STAGE=build
FROM --platform=$BUILDPLATFORM golang:1.22 AS build
FROM --platform=build alpine AS tool
FROM -- alpine AS dashed
COPY --from=build /a /b
RUN --mount=from=build,target=/mnt true
RUN --mount=type=cache,from=build,target=/c true
LABEL note="FROM build AS labelled"
ENV HINT="FROM build AS env"
CMD ["sh", "-c", "echo FROM build AS cmd"]
RUN psql -c "SELECT * FROM pg_tables AS t"
ONBUILD RUN echo hi
`;
  assert.deepEqual(keys(text), ["stage build", "stage tool", "stage dashed"]);
  assert.deepEqual(readDockerfile(text).stages.map((s) => s.image), ["golang:1.22", "alpine", "alpine"]);
});

// @req CODE-32
test("continuations: a trailing backslash (spaces after it allowed) joins the next line, comment and blank lines inside one are skipped, CRLF ends lines, and a FROM can itself be continued", () => {
  const text = `FROM ubuntu:24.04 AS base
RUN apt-get update \\
# FROM base AS in-comment
    && apt-get install -y curl \\   

    && rm -rf /var/lib/apt/lists/* \\
FROM base AS swallowed
FROM \\
  --platform=$BUILDPLATFORM \\
  base \\
  AS \\
  continued
\tFROM\tbase\tAS\ttabbed\r
FROM base AS crlf\r
RUN echo \\\r
FROM base AS crlf-swallowed\r
FROM base AS last
RUN echo \\`;
  assert.deepEqual(keys(text), ["stage base", "stage continued", "from continued base", "stage tabbed", "from tabbed base", "stage crlf", "from crlf base", "stage last", "from last base"]);
  assert.deepEqual(readDockerfile(text).stages.map((s) => s.line), [1, 8, 13, 14, 17]);
});

// @req CODE-32
test("parser directives: # escape= sets the continuation character when it heads the file, in any case and spacing and after a byte-order mark, but not after a blank line, an instruction, a comment or an unknown directive", () => {
  const backtick = "# syntax=docker/dockerfile:1\n# check=skip=all\n# escape=`\nFROM win AS a\nRUN dir C:\\\nFROM a AS b\nRUN echo `\nFROM a AS hidden\n";
  assert.deepEqual(keys(backtick), ["stage a", "stage b", "from b a"]);
  assert.deepEqual(keys("\uFEFF#   ESCAPE = `\nFROM win AS a\nRUN dir C:\\\nFROM a AS b\n"), ["stage a", "stage b", "from b a"]);
  assert.deepEqual(keys("#escape=`\nFROM win AS a\nRUN dir C:\\\nFROM a AS b\n"), ["stage a", "stage b", "from b a"]);
  assert.deepEqual(keys("  \t# escape=`\r\nFROM win AS a\nRUN dir C:\\\nFROM a AS b\n"), ["stage a", "stage b", "from b a"], "an indented directive, CRLF");
  assert.deepEqual(keys("# escape = ` \t \nFROM win AS a\nRUN dir C:\\\nFROM a AS b\n"), ["stage a", "stage b", "from b a"], "blanks after the value");
  const ignored = (head: string) => keys(`${head}FROM alpine AS a\nRUN echo C:\\\nFROM a AS b\nFROM a AS c\n`);
  const heads = ["\n# escape=`\n", "# about this file\n# escape=`\n", "# frontend=custom\n# escape=`\n", "# escape=x\n", "# escape=\\\n# escape=`\n", "# escape\n# escape=`\n", "# escape=\n# escape=`\n", "#!/usr/bin/env docker\n# escape=`\n"];
  for (const head of heads)
    assert.deepEqual(ignored(head), ["stage a", "stage c", "from c a"], JSON.stringify(head));
  assert.deepEqual(keys("FROM alpine AS a\n# escape=`\nRUN echo C:\\\nFROM a AS b\nFROM a AS c\n"), ["stage a", "stage c", "from c a"], "after an instruction");
  assert.deepEqual(keys("# escape=`\n# escape=\\\nFROM alpine AS a\nRUN echo \\\nFROM a AS b\n"), ["stage a", "stage b", "from b a"], "a second escape directive is not read");
});

// @req CODE-32
test("heredocs: a RUN, COPY or ADD (ONBUILD's too) opens one per <<word, quoted or not, <<- strips tabs, on any fd, several on a line; their bodies are never instructions", () => {
  const text = `FROM alpine AS gen
RUN <<EOF
FROM scratch AS phantom
EOF
COPY <<-CONF /etc/app.conf
\tFROM gen AS conf
\tCONF
RUN <<'PY' python3 - && <<"SH" sh
FROM py AS one
PY
FROM sh AS two
SH
RUN 3<<EOF python3 /dev/fd/3
FROM gen AS fd
EOF
ADD <<EOF /x
FROM gen AS added
EOF
ONBUILD RUN <<EOF
FROM gen AS onbuild
EOF
RUN --mount=type=cache,target=/c \\
    <<EOF sh
FROM gen AS continued
EOF
run <<eof
from gen as lower
eof
RUN <<\\EOF cat && <<'A\\B' cat
FROM gen AS escaped
EOF
FROM gen AS single-quoted
A\\B
FROM gen AS out
`;
  assert.deepEqual(keys(text), ["stage gen", "stage out", "from out gen"]);
  assert.deepEqual(readDockerfile(text).stages.map((s) => s.line), [1, 34]);
  const trailing = "# escape=`\nFROM alpine AS a\nRUN cat <<E\\\nFROM a AS b\nE\\\nFROM a AS c\n";
  assert.deepEqual(keys(trailing), ["stage a", "stage c", "from c a"], "a name that ends in a backslash, under a backtick escape");
});

// @req CODE-32
test("no heredoc: a quoted marker, a shift, a here-string, an exec form, an empty delimiter, a word with text before <<, or an instruction that takes none", () => {
  const text = `FROM alpine AS one
RUN echo "<<EOF" && echo '<<END' && echo "a \\" <<Q"
FROM one AS two
RUN echo $((1<<3)) && echo x<<y
FROM one AS three
RUN ["sh", "-c", "cat", "<<EOF"]
FROM one AS four
RUN cat << && cat <<'' && cat <<- && cat <<""
FROM one AS five
ENV X=<<EOF
FROM one AS six
LABEL a <<EOF
FROM one AS seven
RUN cat <<<word && cat <<EOF<in
FROM one AS eight
`;
  const stages = ["stage one", "stage two", "stage three", "stage four", "stage five", "stage six", "stage seven", "stage eight"];
  assert.deepEqual(keys(text).filter((k) => k.startsWith("stage")), stages);
});

// @req CODE-32
test("a heredoc that never closes takes the rest of the file, and one opened in a FROM line is no heredoc", () => {
  assert.deepEqual(keys("FROM alpine AS a\nRUN <<EOF\nFROM a AS b\n"), ["stage a"]);
  assert.deepEqual(keys("FROM alpine AS a\nRUN <<A <<B\nbody\nA\nFROM a AS b\n"), ["stage a"]);
  assert.deepEqual(keys("FROM alpine <<EOF AS a\nFROM a AS b\nEOF\n"), ["stage #0", "stage b"]);
});

// @req CODE-32
test("Unicode: comments, labels, runs and images read as written, a name outside Docker's letters is the stage's ordinal, and names like an object's own properties are only names", () => {
  const text = `\uFEFF# Grüße 🐳: FROM x AS ünï
FROM python:3.12-slim AS app
LABEL maintainer="Zoë Ångström"
RUN echo "日本語"
FROM app AS café
FROM registry.example/ïmage AS i18n
FROM app AS constructor
FROM constructor AS tostring
FROM tostring AS __proto__
FROM app AS hasownproperty
FROM hasOwnProperty AS proto
FROM app\u00a0AS nbsp
`;
  assert.deepEqual(keys(text), [
    "stage app",
    "stage #1",
    "from #1 app",
    "stage i18n",
    "stage constructor",
    "from constructor app",
    "stage tostring",
    "from tostring constructor",
    "stage #5",
    "from #5 tostring",
    "stage hasownproperty",
    "from hasownproperty app",
    "stage proto",
    "from proto hasownproperty",
    "stage #8",
  ]);
  assert.equal(readDockerfile(text).stages[2]!.image, "registry.example/ïmage");
  assert.equal(readDockerfile(text).stages[8]!.image, "app\u00a0AS");
});

// @req CODE-32
test("poisoned input never throws and reads what it can: not text, binary, lone escapes, unclosed expansions and heredocs, and a huge line", () => {
  for (const bad of [null, undefined, 42, {}, ["FROM a"]]) assert.deepEqual(readDockerfile(bad as unknown as string), { stages: [] });
  assert.deepEqual(readDockerfile(""), { stages: [] });
  const garbage = Array.from({ length: 4096 }, (_, i) => String.fromCharCode((i * 7919) % 65536)).join("");
  for (const text of [
    garbage,
    "\\",
    "`",
    "# escape=`\n`",
    "FROM",
    "FROM \\",
    "RUN <<",
    "RUN <<EOF",
    "FROM ${",
    "FROM ${A:-${B:-${C",
    "FROM $",
    "\r\r\r\n\n\r",
    "FROM " + "a".repeat(200_000) + " AS b",
    "RUN " + "<<E ".repeat(5000) + "\n",
    "FROM x AS y\n".repeat(2000),
  ])
    assert.doesNotThrow(() => dockerfileKeys(readDockerfile(text)), JSON.stringify(text.slice(0, 40)));
  assert.deepEqual(readDockerfile("FROM ${A:-${B:-secret}} AS a\nFROM ${C:-open AS b\nFROM ${}x AS c\nFROM $ AS d\n").stages.map((s) => s.image), ["${A}", "${C}", "${}x", "$"]);
});

// @req CODE-32
test("planted secrets are never kept: a global ARG default, a stage ARG default, ENV, a RUN URL with userinfo, a secret mount's id, a FROM ${BASE} whose default is a secret, an inline default, a default whose escaped or quoted } would end it early and an image URL", () => {
  const secrets = ["s3cr3t-arg-default", "stage-arg-s3cr3t", "env-v4lue-s3cr3t", "ci-bot:hunter2-token", "hunter2-token", "npm-token-mount-id", "base-default-s3cr3t", "inline-default-s3cr3t", "img-pass-s3cr3t", "esc-default-s3cr3t", "dq-default-s3cr3t", "sq-default-s3cr3t", "tick-default-s3cr3t"];
  const text = `# syntax=docker/dockerfile:1
ARG BASE=base-default-s3cr3t
ARG TOKEN="s3cr3t-arg-default"
FROM \${BASE} AS build
ARG STAGE_TOKEN=stage-arg-s3cr3t
ENV API_KEY=env-v4lue-s3cr3t
ENV LEGACY env-v4lue-s3cr3t
RUN curl -fsSL https://ci-bot:hunter2-token@git.example.com/x.tgz | tar xz
RUN --mount=type=secret,id=npm-token-mount-id,target=/root/.npmrc npm ci
FROM \${OTHER:-inline-default-s3cr3t} AS inline
FROM \${BASE:-x\\}esc-default-s3cr3t} AS esc
FROM \${BASE:-"}"dq-default-s3cr3t} AS dq
FROM \${BASE:-'}'sq-default-s3cr3t} AS sq
FROM \${BASE:-\`}\`tick-default-s3cr3t} AS tick
FROM https://user:img-pass-s3cr3t@registry.example.com/x AS url
FROM build AS final
`;
  const read = readDockerfile(text);
  const out = JSON.stringify([read, dockerfileKeys(read), dockerStageEntities("Dockerfile", read)]);
  for (const s of secrets) {
    assert.ok(!out.includes(s), `${s} is not kept`);
    assert.ok(!out.includes(Buffer.from(s).toString("base64")), `${s} is not kept in base64`);
  }
  assert.deepEqual(dockerfileKeys(read), ["stage build", "stage inline", "stage esc", "stage dq", "stage sq", "stage tick", "stage url", "stage final", "from final build"]);
  assert.deepEqual(read.stages.map((s) => s.image), ["${BASE}", "${OTHER}", null, null, null, null, null, null]);
});

/** Steps the reader takes for `text`, from the counter passed in. */
const workOf = (text: string) => {
  const work = { n: 0 };
  readDockerfile(text, { work });
  return work.n;
};

// @req CODE-32
test("linear work: doubling the input at most doubles the steps, pathological inputs included", () => {
  const corpusFile = readFileSync(join(import.meta.dirname, "corpus", "dockerfile", "fixtures", "dockerfile", "rails", "Dockerfile"), "utf8");
  const units: [string, (k: number) => string][] = [
    ["golden", (k) => GOLDEN.repeat(k)],
    ["corpus", (k) => corpusFile.repeat(k)],
    ["many stages", (k) => Array.from({ length: 50 * k }, (_, i) => `FROM s${i} AS s${i + 1}\n`).join("")],
    ["continuations", (k) => "RUN a \\\n".repeat(50 * k)],
    ["comments in a continuation", (k) => "RUN a \\\n" + "# c\n\n".repeat(50 * k) + "b\n"],
    ["unclosed heredocs", (k) => "RUN <<EOF\n".repeat(50 * k)],
    ["many heredocs on a line", (k) => "RUN " + "<<E ".repeat(50 * k) + "\n" + "x\nE\n".repeat(50 * k)],
    ["heredoc bodies", (k) => "FROM a AS b\nRUN <<EOF\n" + "FROM a AS c\n".repeat(50 * k) + "EOF\n"],
    ["unclosed quotes", (k) => "RUN " + '"'.repeat(100 * k) + " <<E\nE\n"],
    ["nested expansions", (k) => "FROM " + "${A:-".repeat(50 * k) + " AS x\n"],
    ["directives", (k) => "# escape=`\n".repeat(50 * k) + "FROM a\n"],
    ["backslashes", (k) => "\\".repeat(200 * k)],
    ["long words", (k) => "FROM " + "x".repeat(200 * k) + " AS " + "y".repeat(200 * k) + "\n"],
  ];
  for (const [what, make] of units) {
    const w1 = workOf(make(20));
    const w2 = workOf(make(40));
    assert.ok(w1 > 0, `${what}: the counter passed in is counted`);
    assert.ok(w2 <= 2.2 * w1, `${what}: ${w1} -> ${w2}`);
    assert.ok(w2 <= 8 * make(40).length, `${what}: ${w2} steps for ${make(40).length} chars`);
  }
});

// @req CODE-32
test("the sealed dockerfile corpus passes the detector gate: recall and precision Wilson 95% lower bounds of at least 0.90 on at least 150 predictions", (t) => {
  const dir = join(import.meta.dirname, "corpus", "dockerfile");
  const expect = JSON.parse(readFileSync(join(dir, "expect.json"), "utf8")) as CorpusExpect;
  const fixtures = [...new Set([...expect.positives, ...expect.negatives].map((l) => l.fixture))];
  const found = Object.fromEntries(fixtures.map((f) => [f, keys(readFileSync(join(dir, f), "utf8"))]));
  const score = scoreCorpus(expect, found);
  const gate = accuracyGate(score, expect.gate);
  t.diagnostic(`dockerfile: TP ${score.tp} FP ${score.fp} of ${score.positives} positives; recall lower ${gate.recall.lower?.toFixed(3)}, precision lower ${gate.precision.lower?.toFixed(3)} at n ${gate.precision.n}`);
  for (const m of score.missed) t.diagnostic(`missed ${m.fixture}: ${m.key}`);
  for (const m of score.extra) t.diagnostic(`extra ${m.fixture}: ${m.key}`);
  assert.equal(expect.gate, "detector");
  assert.deepEqual(gate.reasons, []);
  assert.equal(gate.pass, true);
});
