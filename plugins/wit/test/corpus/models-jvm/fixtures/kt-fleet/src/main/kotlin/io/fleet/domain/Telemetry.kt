package io.fleet.domain

import kotlinx.serialization.Serializable

@Serializable
data class TelemetryPoint(val vehicleId: Long, val lat: Double, val lng: Double, val at: Long)

object FleetStats {
    var trips = 0
    var kilometres = 0.0
}
