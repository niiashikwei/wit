package library.lending

import library.ddd.Repository

interface PatronRepository : Repository<Patron, PatronId> {
    fun findByHold(holdId: HoldId): Patron?
}
