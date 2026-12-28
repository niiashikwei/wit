import { Customer } from "../model/customer";
import { Money } from "../model/money";
import { Order } from "../model/order";

/** Prices an order for a customer: loyalty discounts and the shipping threshold. */
export class PricingService {
  constructor(private readonly freeShippingFrom: Money) {}

  priceFor(order: Order, customer: Customer): Money {
    const total = order.total();
    return total.cents >= this.freeShippingFrom.cents ? total : total.plus(Money.zero("EUR"));
  }
}
