package com.acme.payments;

import java.math.BigDecimal;
import java.util.UUID;

public class PaymentGateway {
    protected final Ledger ledger;

    public PaymentGateway(Ledger ledger) {
        this.ledger = ledger;
    }

    public UUID authorize(Card card, BigDecimal amount) {
        if (amount.signum() <= 0) throw new IllegalArgumentException("amount");
        return ledger.hold(card, amount);
    }

    public void capture(UUID authorization) {
        ledger.settle(authorization);
    }

    public void refund(UUID payment, BigDecimal amount) {
        ledger.credit(payment, amount);
    }

    public void voidPayment(UUID authorization) {
        ledger.release(authorization);
    }
}
