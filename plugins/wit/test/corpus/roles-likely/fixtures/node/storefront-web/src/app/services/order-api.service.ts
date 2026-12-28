import { Injectable } from "@angular/core";

@Injectable({ providedIn: "root" })
export class OrderApiService {
  async place(cartId: string): Promise<{ orderId: string }> {
    const res = await fetch("/api/orders", { method: "POST", body: JSON.stringify({ cartId }) });
    return res.json();
  }
}
