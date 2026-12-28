package com.acme.payments;

import java.math.BigDecimal;
import java.util.UUID;

public class GiftCardGateway extends PaymentGateway {
    public GiftCardGateway(Ledger ledger) {
        super(ledger);
    }

    @Override
    public void refund(UUID payment, BigDecimal amount) {
        throw new UnsupportedOperationException("gift cards cannot be refunded");
    }

    @Override
    public void capture(UUID authorization) {
    }

    @Override
    public void voidPayment(UUID authorization) {
        throw new UnsupportedOperationException("gift card holds expire on their own");
    }
}

class StripeGateway extends PaymentGateway {
    StripeGateway(Ledger ledger) {
        super(ledger);
    }

    @Override
    public UUID authorize(Card card, BigDecimal amount) {
        UUID id = super.authorize(card, amount);
        Metrics.count("stripe.authorize");
        return id;
    }
}

class FakePaymentGateway extends PaymentGateway {
    FakePaymentGateway() {
        super(null);
    }

    @Override
    public void capture(UUID authorization) {
    }
}
