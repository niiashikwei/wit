package io.ship.domain

import io.ship.domain.model.Parcel
import io.ship.domain.model.ParcelId
import io.ship.domain.repository.ParcelRepository

class FakeParcelRepository : ParcelRepository {
    val stored = mutableMapOf<ParcelId, Parcel>()
    override suspend fun find(id: ParcelId) = stored[id]
    override suspend fun store(parcel: Parcel) {
        stored[parcel.id] = parcel
    }
}
