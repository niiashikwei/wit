package library.lending.events

import java.time.Instant
import library.ddd.DomainEvent

data class BookPlacedOnHold(val patronId: String, val bookId: String, val at: Instant) : DomainEvent
