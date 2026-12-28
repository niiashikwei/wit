import { randomUUID } from "node:crypto";

export class OrderId {
  private constructor(readonly value: string) {}

  static next(): OrderId {
    return new OrderId(randomUUID());
  }

  static of(value: string): OrderId {
    if (!value) throw new Error("empty order id");
    return new OrderId(value);
  }

  equals(other: OrderId): boolean {
    return this.value === other.value;
  }
}
