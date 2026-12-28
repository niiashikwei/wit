import { describe, expect, it } from "vitest";
import { CustomerId } from "./customer-id";
import { Money } from "./money";
import { Order } from "./order";
import { OrderId } from "./order-id";

class OrderBuilder {
  private lines = 0;
  withLines(n: number) {
    this.lines = n;
    return this;
  }
  build(): Order {
    const o = new Order(OrderId.of("o-1"), new CustomerId("c-1"));
    for (let i = 0; i < this.lines; i++) o.addLine(`sku-${i}`, 1, Money.zero("EUR"));
    return o;
  }
}

class FixedClock {
  now() {
    return new Date("2026-01-01T00:00:00Z");
  }
}

describe("Order", () => {
  it("totals its lines", () => {
    expect(new OrderBuilder().withLines(2).build().total().cents).toBe(0);
    expect(new FixedClock().now().getUTCFullYear()).toBe(2026);
  });
});
