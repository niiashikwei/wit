package io.staffing.people;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.OneToOne;

import java.time.Instant;

@Entity
public class Badge {

    @Id
    private String serial;

    @OneToOne(optional = false)
    @JoinColumn(name = "holder_id", unique = true)
    private Employee holder;

    @Column(name = "issued_at")
    private Instant issuedAt;
}
