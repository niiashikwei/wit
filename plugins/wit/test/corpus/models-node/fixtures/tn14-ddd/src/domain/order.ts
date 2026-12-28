export class OrderId {
  constructor(readonly value: string) {}
}

export class OrderLine {
  constructor(
    readonly sku: string,
    readonly qty: number,
  ) {}
}

export class Order {
  private constructor(
    readonly id: OrderId,
    private readonly lines: OrderLine[],
  ) {}

  static create(id: OrderId): Order {
    return new Order(id, []);
  }

  addLine(sku: string, qty: number): void {
    this.lines.push(new OrderLine(sku, qty));
  }
}
