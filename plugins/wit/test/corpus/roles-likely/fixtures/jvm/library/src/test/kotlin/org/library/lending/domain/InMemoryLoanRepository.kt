package org.library.lending.domain

class InMemoryLoanRepository : LoanRepository {
    private val loans = mutableMapOf<LoanId, Loan>()
    override fun byId(id: LoanId) = loans[id]
    override fun openFor(memberId: String) = loans.values.filter { it.memberId == memberId && it.returnedOn == null }
    override fun save(loan: Loan) {
        loans[loan.id] = loan
    }
}
