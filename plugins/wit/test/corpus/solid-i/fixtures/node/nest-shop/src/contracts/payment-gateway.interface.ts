export interface ChargeResult {
  id: string;
  status: "succeeded" | "pending" | "failed";
}

export interface PaymentGateway {
  charge(amountCents: number, currency: string, source: string): Promise<ChargeResult>;
  capture(chargeId: string): Promise<ChargeResult>;
  refund(chargeId: string, amountCents?: number): Promise<ChargeResult>;
  void(chargeId: string): Promise<void>;
}
