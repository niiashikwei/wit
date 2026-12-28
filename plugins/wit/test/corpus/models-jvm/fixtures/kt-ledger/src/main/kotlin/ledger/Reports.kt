package ledger

import java.math.BigDecimal

data class TrialBalance(val account: String, val debit: BigDecimal, val credit: BigDecimal)

sealed interface LedgerEvent {
    data class Posted(val postingId: Long) : LedgerEvent
    data class Reversed(val postingId: Long, val reason: String) : LedgerEvent
}

object Formats {
    const val DATE = "yyyy-MM-dd"
    val example = """
        @Entity
        @Table(name = "fake_ledger")
        class Fake(@Id val id: Long, val memo: String)
    """.trimIndent()
}
