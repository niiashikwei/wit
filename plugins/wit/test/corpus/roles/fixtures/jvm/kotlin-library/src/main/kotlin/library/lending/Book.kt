package library.lending

import java.util.UUID
import library.ddd.AggregateRoot
import library.ddd.ValueObject

data class BookId(val value: UUID) : ValueObject

class Book(
    override val id: BookId,
    val isbn: String,
    private var onHold: Boolean = false,
) : AggregateRoot<BookId>(id) {
    fun placeOnHold() {
        onHold = true
    }
}
