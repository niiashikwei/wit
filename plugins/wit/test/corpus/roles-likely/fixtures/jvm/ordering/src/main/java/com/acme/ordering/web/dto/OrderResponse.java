package com.acme.ordering.web.dto;

import java.math.BigDecimal;

public record OrderResponse(String id, String status, BigDecimal total) {}
