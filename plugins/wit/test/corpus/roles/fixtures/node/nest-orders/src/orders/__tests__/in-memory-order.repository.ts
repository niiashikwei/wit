import { OrderRepository } from '../domain/order.repository';
import { Order } from '../domain/order.aggregate';

export class InMemoryOrderRepository implements OrderRepository {
  private readonly rows = new Map<string, Order>();
  async save(order: Order) { this.rows.set('x', order); }
  async byId(id: string) { return this.rows.get(id) ?? null; }
  async findByCustomer() { return [...this.rows.values()]; }
}
