package shop.db

import org.jetbrains.exposed.dao.id.LongIdTable

/** An Exposed table object: Exposed's own DSL, not JPA. */
object Users : LongIdTable("users") {
    val email = varchar("email", 320).uniqueIndex()
    val name = varchar("name", 100)
}
