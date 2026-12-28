package org.library.lending.domain

import java.time.LocalDate
import java.util.UUID
import org.library.catalog.domain.BookId

data class LoanId(val value: UUID)

class Loan(val id: LoanId, val bookId: BookId, val memberId: String, val due: LocalDate) {
    var returnedOn: LocalDate? = null
        private set

    fun giveBack(on: LocalDate) {
        check(returnedOn == null) { "already returned" }
        returnedOn = on
    }

    fun daysLate(on: LocalDate): Long = maxOf(0, on.toEpochDay() - due.toEpochDay())
}
