package ledger

import jakarta.persistence.*
import java.math.BigDecimal

const val SCHEMA_PREFIX = "lg"
private const val ENTRIES = "${SCHEMA_PREFIX}_entries"

@Entity
@Table(name = ENTRIES)
class Entry(
    @field:Id @field:GeneratedValue val id: Long? = null,
    @field:Column(name = "`from`") val from: String,
    @field:Column(name = "\"to\"") val to: String,
    @field:Column(precision = 19, scale = 4) val amount: BigDecimal,
    @field:ManyToOne @field:JoinColumn(name = "book_id") val book: Book,
    @Transient val note: String? = null,
)

@Entity
@Table(name = Book.TABLE)
class Book(
    @Id @GeneratedValue var id: Long? = null,
    var title: String,
    @Column(name = "opened_on") var openedOn: java.time.LocalDate,
) {
    companion object {
        const val TABLE = "${SCHEMA_PREFIX}_books"
    }
}
