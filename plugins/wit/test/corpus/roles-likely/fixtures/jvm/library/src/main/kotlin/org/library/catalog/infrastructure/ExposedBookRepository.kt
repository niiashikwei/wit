package org.library.catalog.infrastructure

import org.jetbrains.exposed.sql.transactions.transaction
import org.library.catalog.domain.*

class ExposedBookRepository : BookRepository {
    override fun byId(id: BookId): Book? = transaction { null }
    override fun byIsbn(isbn: Isbn): Book? = transaction { null }
    override fun save(book: Book) = transaction { }
}
