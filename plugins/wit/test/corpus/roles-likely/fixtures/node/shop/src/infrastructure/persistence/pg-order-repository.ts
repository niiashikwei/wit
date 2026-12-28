import { Pool } from "pg";
import { Order } from "../../domain/model/order";
import { OrderId } from "../../domain/model/order-id";
import { OrderRepository } from "../../domain/repositories/order-repository";

export class PgOrderRepository implements OrderRepository {
  constructor(private readonly pool: Pool) {}

  nextId(): OrderId {
    return OrderId.next();
  }

  async byId(id: OrderId): Promise<Order | undefined> {
    const { rows } = await this.pool.query("select * from orders where id = $1", [id.value]);
    return rows[0] ? this.toDomain(rows[0]) : undefined;
  }

  async save(order: Order): Promise<void> {
    await this.pool.query("insert into orders (id) values ($1) on conflict do nothing", [order.id.value]);
  }

  private toDomain(row: { id: string }): Order {
    return Object.assign(Object.create(Order.prototype), row);
  }
}
