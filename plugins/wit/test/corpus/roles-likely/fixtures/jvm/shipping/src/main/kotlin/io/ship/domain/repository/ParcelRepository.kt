package io.ship.domain.repository

import io.ship.domain.model.Parcel
import io.ship.domain.model.ParcelId

interface ParcelRepository {
    suspend fun find(id: ParcelId): Parcel?
    suspend fun store(parcel: Parcel)
}
