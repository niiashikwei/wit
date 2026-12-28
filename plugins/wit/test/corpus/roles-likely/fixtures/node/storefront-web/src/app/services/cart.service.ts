import { HttpClient } from "@angular/common/http";
import { Injectable } from "@angular/core";

@Injectable({ providedIn: "root" })
export class CartService {
  constructor(private readonly http: HttpClient) {}

  add(productId: string, quantity = 1) {
    return this.http.post("/api/cart/items", { productId, quantity });
  }

  clear() {
    return this.http.delete("/api/cart");
  }
}
