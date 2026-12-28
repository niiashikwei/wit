export class PlaceOrderCommand {
  constructor(
    readonly customerId: string,
    readonly lines: { sku: string; quantity: number }[],
  ) {}
}
