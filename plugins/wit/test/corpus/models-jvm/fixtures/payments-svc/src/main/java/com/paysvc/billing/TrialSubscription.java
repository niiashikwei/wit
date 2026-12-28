package com.paysvc.billing;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;

import java.time.LocalDate;

@Entity
public class TrialSubscription extends Subscription {

    @Column(name = "trial_ends_on")
    private LocalDate trialEndsOn;
}
