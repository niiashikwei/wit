package org.library.catalog.domain

interface BookRepository {
    fun byId(id: BookId): Book?
    fun byIsbn(isbn: Isbn): Book?
    fun save(book: Book)
}
