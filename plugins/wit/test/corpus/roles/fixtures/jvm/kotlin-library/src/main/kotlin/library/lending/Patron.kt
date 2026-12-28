package library.lending

import java.util.UUID
import library.ddd.AggregateRoot
import library.ddd.Entity
import library.ddd.ValueObject

@JvmInline
value class PatronId(val value: UUID) : ValueObject

data class HoldId(val value: UUID) : ValueObject

class Hold(override val id: HoldId, val bookId: BookId) : Entity<HoldId>(id)

class Patron(override val id: PatronId, private val holds: MutableList<Hold> = mutableListOf()) :
    AggregateRoot<PatronId>(id) {
    fun hold(book: BookId) = holds.add(Hold(HoldId(UUID.randomUUID()), book))
}
