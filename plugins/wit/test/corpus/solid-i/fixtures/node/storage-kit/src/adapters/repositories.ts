import { readFile } from "node:fs/promises";
import type { Pool } from "pg";
import type { Repository } from "../ports";

export type User = { id: string; email: string };
export type Product = { id: string; name: string; price: number };

export class PgUserRepository implements Repository<User> {
  constructor(private readonly pool: Pool) {}
  async findById(id: string): Promise<User | null> {
    const { rows } = await this.pool.query("select id, email from users where id = $1", [id]);
    return rows[0] ?? null;
  }
  async findAll(): Promise<User[]> {
    return (await this.pool.query("select id, email from users")).rows;
  }
  async count(): Promise<number> {
    return Number((await this.pool.query("select count(*) as n from users")).rows[0].n);
  }
  async save(user: User): Promise<void> {
    await this.pool.query("insert into users (id, email) values ($1, $2) on conflict (id) do update set email = $2", [user.id, user.email]);
  }
  async remove(id: string): Promise<void> {
    await this.pool.query("delete from users where id = $1", [id]);
  }
}

export class CsvProductRepository implements Repository<Product> {
  constructor(private readonly file: string) {}

  private async rows(): Promise<Product[]> {
    const text = await readFile(this.file, "utf8");
    return text.trim().split("\n").slice(1).map((line) => {
      const [id, name, price] = line.split(",");
      return { id: id!, name: name!, price: Number(price) };
    });
  }

  async findById(id: string): Promise<Product | null> {
    return (await this.rows()).find((p) => p.id === id) ?? null;
  }

  async findAll(): Promise<Product[]> {
    return this.rows();
  }

  async count(): Promise<number> {
    return (await this.rows()).length;
  }

  async save(_product: Product): Promise<void> {
    throw new Error("CsvProductRepository is read-only; save is not supported");
  }

  async remove(_id: string): Promise<void> {
    throw new Error("CsvProductRepository is read-only; remove is not supported");
  }
}
