import { Money } from "./money";
import { OrderId } from "./order-id";

export class OrderPlaced {
  readonly occurredAt = new Date();
  constructor(
    readonly orderId: OrderId,
    readonly total: Money,
  ) {}
}
