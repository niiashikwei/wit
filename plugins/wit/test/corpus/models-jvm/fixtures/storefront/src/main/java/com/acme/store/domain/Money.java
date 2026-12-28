package com.acme.store.domain;

import javax.persistence.Column;
import javax.persistence.Embeddable;
import java.math.BigDecimal;

@Embeddable
public class Money {

    @Column(name = "amount_cents")
    private long cents;

    @Column(length = 3)
    private String currency;

    protected Money() {
    }

    public Money(long cents, String currency) {
        this.cents = cents;
        this.currency = currency;
    }

    public BigDecimal toDecimal() {
        return BigDecimal.valueOf(cents, 2);
    }

    public Money plus(Money other) {
        return new Money(cents + other.cents, currency);
    }
}
