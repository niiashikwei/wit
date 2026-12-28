package com.example.shop.service;

import java.time.LocalDate;
import java.util.List;

import org.springframework.stereotype.Service;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;

/** Builds sales reports. It is a service, not a controller, whatever its annotations say. */
@Service
@RequestMapping("/reports")
public class ReportService {

    private final SalesRepository sales;

    public ReportService(SalesRepository sales) {
        this.sales = sales;
    }

    @GetMapping("/daily")
    public List<SalesLine> daily(LocalDate day) {
        return sales.between(day, day.plusDays(1));
    }

    @GetMapping("/monthly")
    public List<SalesLine> monthly(LocalDate month) {
        return sales.between(month.withDayOfMonth(1), month.plusMonths(1).withDayOfMonth(1));
    }
}
