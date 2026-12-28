package io.ship.domain.model

import java.util.UUID

data class ParcelId(val value: UUID)

data class Dimensions(val lengthCm: Int, val widthCm: Int, val heightCm: Int) {
    val volume get() = lengthCm * widthCm * heightCm
}

enum class ParcelState { CREATED, IN_TRANSIT, DELIVERED, RETURNED }

class Parcel(val id: ParcelId, val tracking: TrackingNumber, val size: Dimensions) {
    var state = ParcelState.CREATED
        private set

    fun handOver() {
        check(state == ParcelState.CREATED)
        state = ParcelState.IN_TRANSIT
    }

    fun deliver() {
        state = ParcelState.DELIVERED
    }
}
