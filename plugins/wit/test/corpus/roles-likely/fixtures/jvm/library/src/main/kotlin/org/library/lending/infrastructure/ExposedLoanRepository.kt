package org.library.lending.infrastructure

import org.jetbrains.exposed.sql.*
import org.jetbrains.exposed.sql.transactions.transaction
import org.library.lending.domain.Loan
import org.library.lending.domain.LoanId
import org.library.lending.domain.LoanRepository

class ExposedLoanRepository : LoanRepository {
    override fun byId(id: LoanId): Loan? = transaction { null }

    override fun openFor(memberId: String): List<Loan> = transaction { emptyList() }

    override fun save(loan: Loan) {
        transaction { }
    }
}
