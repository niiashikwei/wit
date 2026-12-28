package org.library.catalog.domain

import java.time.Instant

data class BookAdded(val bookId: BookId, val at: Instant = Instant.now())

data class BookRemoved(val bookId: BookId, val reason: String)
