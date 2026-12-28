package com.acme.payments;

public abstract class AbstractGateway {
    public abstract void settle(String batchId);

    public String name() {
        return getClass().getSimpleName();
    }
}

class CashGateway extends AbstractGateway {
    @Override
    public void settle(String batchId) {
        throw new UnsupportedOperationException("cash settles at the till");
    }
}
