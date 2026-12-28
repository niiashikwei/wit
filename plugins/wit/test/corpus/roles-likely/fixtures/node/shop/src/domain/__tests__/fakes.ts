import { Order } from "../model/order";
import { OrderId } from "../model/order-id";
import { OrderRepository } from "../repositories/order-repository";
import { Money } from "../model/money";

export class FakeOrderRepository implements OrderRepository {
  readonly saved = new Map<string, Order>();
  nextId() {
    return OrderId.of(String(this.saved.size + 1));
  }
  async byId(id: OrderId) {
    return this.saved.get(id.value);
  }
  async save(order: Order) {
    this.saved.set(order.id.value, order);
  }
}

export class StubPricingService {
  priceFor(): Money {
    return Money.zero("EUR");
  }
}
