import type { Exporter } from "../contracts/ports";

type Row = Record<string, string | number>;

export class ReportExporter implements Exporter<Row> {
  toCsv(rows: Row[]): string {
    const cols = Object.keys(rows[0] ?? {});
    return [cols.join(","), ...rows.map((r) => cols.map((c) => String(r[c] ?? "")).join(","))].join("\n");
  }

  toJson(rows: Row[]): string {
    return JSON.stringify(rows, null, 2);
  }

  async toXlsx(rows: Row[]): Promise<Buffer> {
    throw new Error(`XLSX export not implemented (${rows.length} rows)`);
  }
}

export class LegacyExporter implements Exporter<Row> {
  toCsv(rows: Row[]): string {
    // throw new Error("not implemented") until the v1 format is retired
    return rows.map((r) => Object.values(r).join(";")).join("\r\n");
  }

  toJson(rows: Row[]): string {
    console.warn("toJson is not implemented in v1 clients; sending the v2 shape");
    return JSON.stringify({ rows });
  }

  async toXlsx(rows: Row[]): Promise<Buffer> {
    const { utils, write } = await import("xlsx");
    const book = utils.book_new();
    utils.book_append_sheet(book, utils.json_to_sheet(rows), "Report");
    return write(book, { type: "buffer" }) as Buffer;
  }
}
