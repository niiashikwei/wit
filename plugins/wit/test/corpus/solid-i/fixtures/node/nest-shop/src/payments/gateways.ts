import { Injectable, NotImplementedException } from "@nestjs/common";
import Stripe from "stripe";
import type { ChargeResult, PaymentGateway } from "../contracts/payment-gateway.interface";
import { PaypalClient } from "./paypal-client";

@Injectable()
export class StripeGateway implements PaymentGateway {
  constructor(private readonly stripe: Stripe) {}

  async charge(amountCents: number, currency: string, source: string): Promise<ChargeResult> {
    const intent = await this.stripe.paymentIntents.create({ amount: amountCents, currency, payment_method: source, capture_method: "manual", confirm: true });
    return { id: intent.id, status: intent.status === "requires_capture" ? "pending" : "failed" };
  }

  async capture(chargeId: string): Promise<ChargeResult> {
    const intent = await this.stripe.paymentIntents.capture(chargeId);
    return { id: intent.id, status: intent.status === "succeeded" ? "succeeded" : "failed" };
  }

  async refund(chargeId: string, amountCents?: number): Promise<ChargeResult> {
    const refund = await this.stripe.refunds.create({ payment_intent: chargeId, amount: amountCents });
    return { id: refund.id, status: refund.status === "succeeded" ? "succeeded" : "pending" };
  }

  async void(chargeId: string): Promise<void> {
    throw new NotImplementedException();
  }
}

@Injectable()
export class PaypalGateway implements PaymentGateway {
  constructor(private readonly client: PaypalClient) {}

  async charge(amountCents: number, currency: string): Promise<ChargeResult> {
    const order = await this.client.createOrder({ amount: (amountCents / 100).toFixed(2), currency });
    return { id: order.id, status: "pending" };
  }

  async capture(chargeId: string): Promise<ChargeResult> {
    const result = await this.client.captureOrder(chargeId);
    return { id: result.id, status: result.status === "COMPLETED" ? "succeeded" : "failed" };
  }

  async refund(chargeId: string, amountCents?: number): Promise<ChargeResult> {
    throw new NotImplementedException("PayPal refunds are not supported yet");
  }

  async void(chargeId: string): Promise<void> {
    throw new NotImplementedException("PayPal voids are not supported yet");
  }
}
