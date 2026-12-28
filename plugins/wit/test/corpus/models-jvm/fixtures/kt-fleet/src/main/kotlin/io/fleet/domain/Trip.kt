package io.fleet.domain

import jakarta.persistence.Column
import jakarta.persistence.Entity as JpaEntity
import jakarta.persistence.GeneratedValue
import jakarta.persistence.Id
import jakarta.persistence.JoinColumn
import jakarta.persistence.ManyToOne
import java.time.Instant

@JpaEntity
class Trip(
    @Id @GeneratedValue val id: Long? = null,
    @ManyToOne @JoinColumn(name = "vehicle_id") val vehicle: Vehicle,
    @Column(name = "started_at") val startedAt: Instant,
    @Column(name = "ended_at") val endedAt: Instant? = null,
    val distanceKm: Double = 0.0,
)
