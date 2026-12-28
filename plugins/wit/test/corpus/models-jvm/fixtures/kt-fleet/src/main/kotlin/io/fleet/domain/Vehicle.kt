package io.fleet.domain

import jakarta.persistence.AttributeOverride
import jakarta.persistence.AttributeOverrides
import jakarta.persistence.Column
import jakarta.persistence.DiscriminatorValue
import jakarta.persistence.Embedded
import jakarta.persistence.Entity
import jakarta.persistence.Inheritance
import jakarta.persistence.InheritanceType
import jakarta.persistence.ManyToOne
import jakarta.persistence.Table

@Entity
@Table(name = "vehicles")
@Inheritance(strategy = InheritanceType.SINGLE_TABLE)
abstract class Vehicle(
    @Column(name = "plate_no", unique = true)
    var plate: String,
    @ManyToOne
    var depot: Depot? = null,
) : AbstractEntity() {
    @Embedded
    var position: GeoPoint = GeoPoint()

    @Embedded
    @AttributeOverrides(
        AttributeOverride(name = "lat", column = Column(name = "home_lat")),
        AttributeOverride(name = "lng", column = Column(name = "home_lng")),
    )
    var home: GeoPoint? = null
}

@Entity
@DiscriminatorValue("TRUCK")
class Truck(plate: String, @Column(name = "payload_kg") var payloadKg: Int = 0) : Vehicle(plate)

@Entity
@DiscriminatorValue("VAN")
class Van(plate: String, var seats: Int = 2) : Vehicle(plate)
