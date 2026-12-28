package ledger

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.FetchType
import jakarta.persistence.GeneratedValue
import jakarta.persistence.GenerationType
import jakarta.persistence.Id
import jakarta.persistence.JoinColumn
import jakarta.persistence.ManyToOne
import jakarta.persistence.Table
import jakarta.persistence.Transient
import java.math.BigDecimal
import java.time.Instant

@Entity
@Table(name = "postings")
class Posting {
    @Id
    @GeneratedValue(strategy = GenerationType.SEQUENCE)
    var id: Long = 0

    @ManyToOne(fetch = FetchType.LAZY)
    lateinit var account: Account

    @ManyToOne
    @JoinColumn(name = "entry_id")
    var entry: Entry? = null

    var amount: BigDecimal = BigDecimal.ZERO

    @Column(name = "posted_at")
    var postedAt: Instant = Instant.now()

    val isDebit: Boolean
        get() = amount.signum() < 0

    @Transient
    var preview: String = ""

    fun reverse(): Posting = Posting().also { it.amount = amount.negate() }
}
