import { AggregateRoot } from "../shared/aggregate-root";
import { CustomerId } from "./customer-id";
import { Money } from "./money";
import { OrderId } from "./order-id";
import { OrderPlaced } from "./order-placed";
import { OrderStatus } from "./order-status";

export class OrderLine {
  constructor(
    readonly sku: string,
    readonly quantity: number,
    readonly unitPrice: Money,
  ) {}

  total(): Money {
    return this.unitPrice.times(this.quantity);
  }
}

export class Order extends AggregateRoot<OrderId> {
  private lines: OrderLine[] = [];
  private status = OrderStatus.Draft;

  constructor(id: OrderId, readonly customerId: CustomerId) {
    super(id);
  }

  addLine(sku: string, quantity: number, unitPrice: Money): void {
    if (this.status !== OrderStatus.Draft) throw new Error("order is not a draft");
    this.lines.push(new OrderLine(sku, quantity, unitPrice));
  }

  place(): void {
    this.status = OrderStatus.Placed;
    this.record(new OrderPlaced(this.id, this.total()));
  }

  total(): Money {
    return this.lines.reduce((sum, l) => sum.plus(l.total()), Money.zero("EUR"));
  }
}
