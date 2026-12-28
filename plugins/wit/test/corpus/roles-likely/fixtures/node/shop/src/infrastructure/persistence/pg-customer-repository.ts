import { Pool } from "pg";
import { Customer } from "../../domain/model/customer";
import { CustomerId } from "../../domain/model/customer-id";
import { CustomerRepository } from "../../domain/repositories/customer-repository";

export class PgCustomerRepository implements CustomerRepository {
  constructor(private readonly pool: Pool) {}

  async byId(id: CustomerId) {
    const { rows } = await this.pool.query("select * from customers where id = $1", [id.value]);
    return rows[0] && new Customer(id, rows[0].name, rows[0].email);
  }

  async byEmail(email: string) {
    const { rows } = await this.pool.query("select * from customers where email = $1", [email]);
    return rows[0] && new Customer(new CustomerId(rows[0].id), rows[0].name, email);
  }

  async save(c: Customer) {
    await this.pool.query("update customers set name = $2 where id = $1", [c.id.value, ""]);
  }
}
