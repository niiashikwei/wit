package io.fleet.domain

import jakarta.persistence.GeneratedValue
import jakarta.persistence.Id
import jakarta.persistence.MappedSuperclass
import jakarta.persistence.Version
import java.time.Instant

@MappedSuperclass
abstract class AbstractEntity {
    @Id
    @GeneratedValue
    var id: Long? = null

    @Version
    var version: Int = 0

    var createdAt: Instant = Instant.now()

    override fun equals(other: Any?): Boolean = other is AbstractEntity && id != null && id == other.id

    override fun hashCode(): Int = javaClass.hashCode()
}
