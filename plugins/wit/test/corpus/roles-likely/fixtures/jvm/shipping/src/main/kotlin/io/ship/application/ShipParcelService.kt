package io.ship.application

import io.ship.domain.model.*
import io.ship.domain.repository.ParcelRepository
import io.ship.domain.service.RoutingService
import java.util.UUID

class ShipParcelService(private val parcels: ParcelRepository, private val routing: RoutingService) {
    suspend fun ship(tracking: String, size: Dimensions, from: String): String {
        val parcel = Parcel(ParcelId(UUID.randomUUID()), TrackingNumber(tracking), size)
        parcel.handOver()
        parcels.store(parcel)
        return routing.nextHub(parcel, from)
    }
}
