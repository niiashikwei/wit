package org.library.catalog.domain

import java.util.UUID

data class BookId(val value: UUID) {
    companion object {
        fun new() = BookId(UUID.randomUUID())
    }
}

@JvmInline
value class Isbn(val value: String) {
    init {
        require(value.length == 13 && value.all { it.isDigit() }) { "ISBN-13 expected" }
    }
}

class Book(val id: BookId, val isbn: Isbn, title: String, val authorId: AuthorId) {
    var title: String = title
        private set

    fun retitle(newTitle: String) {
        require(newTitle.isNotBlank())
        title = newTitle
    }
}
