package org.library.lending.application

import org.library.catalog.domain.BookId
import org.library.lending.domain.Loan
import org.library.lending.domain.LoanId
import org.library.lending.domain.LoanRepository
import org.springframework.stereotype.Service
import java.time.LocalDate
import java.util.UUID

@Service
class LendingService(private val loans: LoanRepository) {
    fun lend(bookId: BookId, memberId: String, today: LocalDate): LoanId {
        require(loans.openFor(memberId).size < 5) { "too many loans" }
        val loan = Loan(LoanId(UUID.randomUUID()), bookId, memberId, today.plusWeeks(3))
        loans.save(loan)
        return loan.id
    }
}
