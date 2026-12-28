// The schema replay's model readers for the JVM and Node (ARCH-35): JPA entities through `models-jvm`
// (CODE-23), paired with Flyway and Liquibase, and TypeORM entities through `models-node` (CODE-22),
// paired with TypeORM's migrations, which no 2.14 leaf reads, so they always stand alone.
import type { Work } from "../code/tokenize.ts";
import { readJvmModels, resolveJvmModels } from "../detectors/models-jvm.ts";
import { nodeModels } from "../detectors/models-node.ts";
import type { ModelEntity } from "../modelTypes.ts";
import { modelOps, type Reader, type SourceFile, type SourceRead } from "./source-types.ts";

/** One model read of a framework's whole project, or none when it found nothing. */
const project = (framework: string, tools: string[], ents: ModelEntity[]): SourceRead => ({
  namespaces: [],
  models: ents.length ? [{ framework, context: "", pair: { tools }, ops: modelOps(ents) }] : [],
});

export const jvmReader: Reader = {
  id: "jvm",
  claims: (p) => p.endsWith(".java") || p.endsWith(".kt"),
  keeps: (t) => t.includes("persistence"),
  read: (files: SourceFile[], work: Work) =>
    project("jpa", ["flyway", "liquibase"], resolveJvmModels(files.map((f) => readJvmModels(f.path, f.text, work)), work)),
};

const NODE = /\.(?:[cm]?[jt]s)$/;
export const nodeReader: Reader = {
  id: "node",
  claims: (p) => NODE.test(p) && !p.endsWith(".d.ts"),
  keeps: (t) => t.includes("typeorm"),
  read: (files: SourceFile[], work: Work) => project("typeorm", ["typeorm"], nodeModels(files, { work })),
};
