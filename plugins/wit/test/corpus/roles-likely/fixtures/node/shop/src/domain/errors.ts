export class OrderNotFoundError extends Error {
  constructor(id: string) {
    super(`order ${id} not found`);
  }
}

export class InsufficientStockError extends Error {
  constructor(readonly sku: string) {
    super(`not enough stock for ${sku}`);
  }
}
