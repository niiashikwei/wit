import { TestBed } from "@angular/core/testing";
import { of } from "rxjs";
import { ProductService } from "./product.service";

class ProductServiceStub {
  list() {
    return of([]);
  }
}

describe("ProductService", () => {
  it("is provided", () => {
    TestBed.configureTestingModule({ providers: [{ provide: ProductService, useClass: ProductServiceStub }] });
    expect(TestBed.inject(ProductService)).toBeTruthy();
  });
});
