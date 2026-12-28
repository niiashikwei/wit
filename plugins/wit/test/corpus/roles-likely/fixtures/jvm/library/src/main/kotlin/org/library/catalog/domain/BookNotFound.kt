package org.library.catalog.domain

class BookNotFound(id: BookId) : RuntimeException("book $id not found")
