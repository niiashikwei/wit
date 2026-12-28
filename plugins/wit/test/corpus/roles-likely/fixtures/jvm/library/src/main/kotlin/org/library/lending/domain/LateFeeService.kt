package org.library.lending.domain

import java.math.BigDecimal
import java.time.LocalDate

class LateFeeService(private val perDay: BigDecimal, private val cap: BigDecimal) {
    fun feeFor(loan: Loan, on: LocalDate): BigDecimal =
        (perDay * BigDecimal(loan.daysLate(on))).min(cap)
}
