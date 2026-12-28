/** A row of a model detector (detectors/models-python.ts, detectors/models-node.ts, detectors/models-dotnet.ts, detectors/models-jvm.ts):
 *  a table, a column or a foreign key, keyed `table <name>`, `column <table>.<column>` or `fk <table>.<column> -> <table>`. */
export type Framework = "django" | "sqlalchemy" | "typeorm" | "efcore" | "jpa";
export type ModelEntity = { kind: "table" | "column" | "fk"; framework: Framework; table: string; column?: string; target?: string; key: string };
