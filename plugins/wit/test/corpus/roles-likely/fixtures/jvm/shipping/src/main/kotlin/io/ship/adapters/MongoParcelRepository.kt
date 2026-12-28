package io.ship.adapters

import io.ship.domain.model.Parcel
import io.ship.domain.model.ParcelId
import io.ship.domain.repository.ParcelRepository
import org.springframework.data.mongodb.core.ReactiveMongoTemplate
import kotlinx.coroutines.reactive.awaitFirstOrNull

class MongoParcelRepository(private val mongo: ReactiveMongoTemplate) : ParcelRepository {
    override suspend fun find(id: ParcelId): Parcel? = mongo.findById(id.value, Parcel::class.java).awaitFirstOrNull()

    override suspend fun store(parcel: Parcel) {
        mongo.save(parcel).awaitFirstOrNull()
    }
}
