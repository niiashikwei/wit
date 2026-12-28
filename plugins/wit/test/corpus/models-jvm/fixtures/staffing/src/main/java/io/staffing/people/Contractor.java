package io.staffing.people;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;

import java.math.BigDecimal;

/** A contractor is an engineer we don't employ directly. */
@Entity
@Table(name = "contractors")
public class Contractor extends Engineer {

    @Column(name = "agency")
    private String agencyName;

    @Column(name = "day_rate", precision = 10, scale = 2)
    private BigDecimal dayRate;
}
