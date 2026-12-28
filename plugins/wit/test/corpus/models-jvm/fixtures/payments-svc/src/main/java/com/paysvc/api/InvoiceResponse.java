package com.paysvc.api;

import com.fasterxml.jackson.annotation.JsonProperty;

import java.time.LocalDate;

public class InvoiceResponse {

    @JsonProperty("invoice_no")
    private String number;

    @JsonProperty("due_on")
    private LocalDate dueOn;

    @JsonProperty("paid_cents")
    private long paidCents;
}
