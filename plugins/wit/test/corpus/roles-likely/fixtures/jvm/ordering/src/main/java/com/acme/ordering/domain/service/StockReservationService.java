package com.acme.ordering.domain.service;

import com.acme.ordering.domain.model.Order;
import java.util.Map;

public class StockReservationService {
    public boolean canReserve(Order order, Map<String, Integer> available) {
        return available.values().stream().allMatch(q -> q > 0);
    }
}
