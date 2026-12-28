import type { ChargeResult, PaymentGateway } from "../../contracts/payment-gateway.interface";

export class InMemoryPaymentGateway implements PaymentGateway {
  readonly charges = new Map<string, number>();

  async charge(amountCents: number): Promise<ChargeResult> {
    const id = `ch_${this.charges.size + 1}`;
    this.charges.set(id, amountCents);
    return { id, status: "succeeded" };
  }

  async capture(): Promise<ChargeResult> {
    throw new Error("not implemented");
  }

  async refund(): Promise<ChargeResult> {
    throw new Error("not implemented");
  }

  async void(): Promise<void> {}
}
