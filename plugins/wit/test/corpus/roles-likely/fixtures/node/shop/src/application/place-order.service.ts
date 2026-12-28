import { Order } from "../domain/model/order";
import { CustomerId } from "../domain/model/customer-id";
import { Money } from "../domain/model/money";
import { OrderRepository } from "../domain/repositories/order-repository";
import { PlaceOrderCommand } from "./commands/place-order.command";

export class PlaceOrderService {
  constructor(private readonly orders: OrderRepository) {}

  async execute(cmd: PlaceOrderCommand): Promise<string> {
    const order = new Order(this.orders.nextId(), new CustomerId(cmd.customerId));
    for (const l of cmd.lines) order.addLine(l.sku, l.quantity, Money.zero("EUR"));
    order.place();
    await this.orders.save(order);
    return order.id.value;
  }
}
