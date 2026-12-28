package com.acme.payments;

import java.math.BigDecimal;
import java.util.UUID;

class MockGateway extends PaymentGateway {
    MockGateway() {
        super(new Ledger());
    }

    @Override
    public void refund(UUID payment, BigDecimal amount) {
        throw new UnsupportedOperationException();
    }
}
