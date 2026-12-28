import { Client } from "@elastic/elasticsearch";
import type { Pool } from "pg";
import type { SearchIndex } from "../contracts/ports";

type Doc = { id: string; title: string; body: string };

export class ElasticIndex implements SearchIndex<Doc> {
  constructor(private readonly es: Client, private readonly name: string) {}
  async index(doc: Doc): Promise<void> {
    await this.es.index({ index: this.name, id: doc.id, document: doc });
  }
  async search(query: string, limit = 20): Promise<Doc[]> {
    const res = await this.es.search<Doc>({ index: this.name, size: limit, query: { multi_match: { query, fields: ["title^2", "body"] } } });
    return res.hits.hits.map((h) => h._source!);
  }
  async remove(id: string): Promise<void> {
    await this.es.delete({ index: this.name, id });
  }
  async reindex(): Promise<void> {
    await this.es.indices.refresh({ index: this.name });
  }
}

export class PostgresIndex implements SearchIndex<Doc> {
  constructor(private readonly pool: Pool) {}

  async index(doc: Doc): Promise<void> {
    await this.pool.query("insert into docs (id, title, body) values ($1, $2, $3) on conflict (id) do update set title = $2, body = $3", [doc.id, doc.title, doc.body]);
  }

  async search(query: string, limit = 20): Promise<Doc[]> {
    const { rows } = await this.pool.query("select id, title, body from docs where tsv @@ plainto_tsquery($1) limit $2", [query, limit]);
    return rows;
  }

  async remove(id: string): Promise<void> {
    await this.pool.query("delete from docs where id = $1", [id]);
  }

  async reindex(): Promise<void> {}
}
