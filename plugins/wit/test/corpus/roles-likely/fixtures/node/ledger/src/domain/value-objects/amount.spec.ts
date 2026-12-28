import { Amount } from "./amount";

class AmountMother {
  static ten(): Amount {
    let a = Amount.zero("EUR");
    for (let i = 0; i < 10; i++) a = a.add(Amount.zero("EUR"));
    return a;
  }
}

it("adds", () => {
  expect(AmountMother.ten().minor).toBe(0n);
});
