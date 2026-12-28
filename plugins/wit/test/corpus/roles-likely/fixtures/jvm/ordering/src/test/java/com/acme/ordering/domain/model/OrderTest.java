package com.acme.ordering.domain.model;

import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class OrderTest {
    @Test
    void totalsItsLines() {
        Order order = new Order(OrderId.generate(), new CustomerId("c-1"));
        order.addLine("sku", 2, Money.zero("EUR"));
        assertThat(order.total()).isEqualTo(Money.zero("EUR"));
    }
}
