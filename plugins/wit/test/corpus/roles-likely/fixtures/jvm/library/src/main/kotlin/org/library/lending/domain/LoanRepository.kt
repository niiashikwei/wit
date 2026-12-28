package org.library.lending.domain

interface LoanRepository {
    fun byId(id: LoanId): Loan?
    fun openFor(memberId: String): List<Loan>
    fun save(loan: Loan)
}
