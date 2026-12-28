package io.fleet.domain

import jakarta.persistence.Embeddable

@Embeddable
data class GeoPoint(val lat: Double = 0.0, val lng: Double = 0.0) {
    fun distanceTo(other: GeoPoint): Double = Math.hypot(lat - other.lat, lng - other.lng)
}
