package com.acme.ordering.domain.model;

import java.math.BigDecimal;

public record Money(BigDecimal amount, String currency) {
    public static Money zero(String currency) {
        return new Money(BigDecimal.ZERO, currency);
    }

    public Money plus(Money other) {
        if (!currency.equals(other.currency)) throw new IllegalArgumentException("currency");
        return new Money(amount.add(other.amount), currency);
    }

    public Money times(int n) {
        return new Money(amount.multiply(BigDecimal.valueOf(n)), currency);
    }
}
