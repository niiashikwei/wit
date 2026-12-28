package com.paysvc.billing;

import jakarta.persistence.DiscriminatorValue;
import jakarta.persistence.Entity;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;

@Entity
@DiscriminatorValue("REFUND")
public class Refund extends CardPayment {

    @ManyToOne
    @JoinColumn(name = "original_payment_id")
    private Payment original;

    private String reason;
}
