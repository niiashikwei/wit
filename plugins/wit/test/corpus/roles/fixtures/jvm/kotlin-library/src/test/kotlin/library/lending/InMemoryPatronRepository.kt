package library.lending

class InMemoryPatronRepository : PatronRepository {
    private val rows = mutableMapOf<PatronId, Patron>()

    override fun find(id: PatronId): Patron? = rows[id]

    override fun findByHold(holdId: HoldId): Patron? = null
}
