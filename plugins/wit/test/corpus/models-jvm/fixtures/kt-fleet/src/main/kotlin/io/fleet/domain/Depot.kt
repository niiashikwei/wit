package io.fleet.domain

import jakarta.persistence.Embedded
import jakarta.persistence.Entity
import jakarta.persistence.OneToMany
import jakarta.persistence.Table

@Entity(name = "Depot")
@Table(name = "depots")
class Depot(
    var name: String,
    @Embedded var location: GeoPoint,
    @OneToMany(mappedBy = "depot") val vehicles: MutableSet<Vehicle> = mutableSetOf(),
) : AbstractEntity()
