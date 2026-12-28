import { OrderId } from "../domain/model/order-id";
import { OrderRepository } from "../domain/repositories/order-repository";
import { OrderNotFoundError } from "../domain/errors";

export class OrderQueryService {
  constructor(private readonly orders: OrderRepository) {}

  async summary(id: string) {
    const order = await this.orders.byId(OrderId.of(id));
    if (!order) throw new OrderNotFoundError(id);
    return { id, total: order.total().cents };
  }
}
