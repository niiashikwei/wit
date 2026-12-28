import { Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { InventoryPort } from "../contracts/ports";

@Injectable()
export class WarehouseInventory implements InventoryPort {
  private readonly stock = new Map<string, number>();
  private readonly held = new Map<string, { sku: string; qty: number }>();

  async reserve(sku: string, qty: number): Promise<string> {
    const have = this.stock.get(sku) ?? 0;
    if (have < qty) throw new Error(`only ${have} of ${sku} left`);
    this.stock.set(sku, have - qty);
    const id = randomUUID();
    this.held.set(id, { sku, qty });
    return id;
  }

  async release(reservationId: string): Promise<void> {
    const h = this.held.get(reservationId);
    if (!h) return;
    this.stock.set(h.sku, (this.stock.get(h.sku) ?? 0) + h.qty);
    this.held.delete(reservationId);
  }

  async available(sku: string): Promise<number> {
    return this.stock.get(sku) ?? 0;
  }
}

@Injectable()
export class DropshipInventory implements InventoryPort {
  constructor(private readonly supplierUrl: string) {}

  async reserve(sku: string, qty: number): Promise<string> {
    const res = await fetch(`${this.supplierUrl}/holds`, { method: "POST", body: JSON.stringify({ sku, qty }) });
    return ((await res.json()) as { id: string }).id;
  }

  async release(reservationId: string): Promise<void> {
    // the supplier drops holds on its own after 30 minutes
  }

  async available(sku: string): Promise<number> {
    const res = await fetch(`${this.supplierUrl}/stock/${sku}`);
    return ((await res.json()) as { qty: number }).qty;
  }
}

@Injectable()
export class CachedInventory implements InventoryPort {
  private readonly counts = new Map<string, number>();
  constructor(private readonly inner: InventoryPort) {}

  reserve(sku: string, qty: number): Promise<string> {
    this.counts.delete(sku);
    return this.inner.reserve(sku, qty);
  }

  release(reservationId: string): Promise<void> {
    this.counts.clear();
    return this.inner.release(reservationId);
  }

  async available(sku: string): Promise<number> {
    const hit = this.counts.get(sku);
    if (hit !== undefined) return hit;
    const n = await this.inner.available(sku);
    this.counts.set(sku, n);
    return n;
  }

  warmUp(skus: string[]): Promise<void> {
    throw new Error("not implemented");
  }
}
