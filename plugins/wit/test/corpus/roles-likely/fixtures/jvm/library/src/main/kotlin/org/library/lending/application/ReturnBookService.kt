package org.library.lending.application

import org.library.lending.domain.LateFeeService
import org.library.lending.domain.LoanId
import org.library.lending.domain.LoanRepository
import java.math.BigDecimal
import java.time.LocalDate

class ReturnBookService(private val loans: LoanRepository, private val fees: LateFeeService) {
    fun giveBack(id: LoanId, today: LocalDate): BigDecimal {
        val loan = loans.byId(id) ?: error("no loan $id")
        loan.giveBack(today)
        loans.save(loan)
        return fees.feeFor(loan, today)
    }
}
