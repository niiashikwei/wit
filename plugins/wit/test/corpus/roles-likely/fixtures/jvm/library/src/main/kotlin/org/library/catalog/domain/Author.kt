package org.library.catalog.domain

import java.util.UUID

data class AuthorId(val value: UUID)

class Author(val id: AuthorId, var name: String) {
    private val pseudonyms = mutableSetOf<String>()

    fun addPseudonym(p: String) {
        pseudonyms += p
    }
}
