package clinic.rooms

import org.jetbrains.exposed.sql.Table

object Rooms : Table("rooms") {
    val id = integer("id").autoIncrement()
    val label = varchar("label", 32)
    override val primaryKey = PrimaryKey(id)
}
