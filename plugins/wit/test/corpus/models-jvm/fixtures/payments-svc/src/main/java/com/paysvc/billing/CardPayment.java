package com.paysvc.billing;

import jakarta.persistence.Column;
import jakarta.persistence.DiscriminatorValue;
import jakarta.persistence.Entity;
import jakarta.persistence.Transient;

@Entity
@DiscriminatorValue("CARD")
public class CardPayment extends Payment {

    @Column(name = "card_last4", length = 4)
    private String last4;

    private String brand;

    /** The full card number is only held in memory while the payment is authorised. */
    @Transient
    private String pan;

    @Override
    public String describe() {
        return brand + " ending " + last4;
    }
}
