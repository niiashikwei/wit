package org.library.lending.domain

import kotlin.test.Test
import kotlin.test.assertEquals
import java.time.LocalDate
import java.util.UUID
import org.library.catalog.domain.BookId

class LoanTest {
    @Test
    fun countsDaysLate() {
        val loan = Loan(LoanId(UUID.randomUUID()), BookId.new(), "m1", LocalDate.of(2026, 1, 1))
        assertEquals(3, loan.daysLate(LocalDate.of(2026, 1, 4)))
    }
}
