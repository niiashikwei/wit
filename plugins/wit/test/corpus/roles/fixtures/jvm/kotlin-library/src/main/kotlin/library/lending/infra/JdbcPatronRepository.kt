package library.lending.infra

import library.lending.HoldId
import library.lending.Patron
import library.lending.PatronId
import library.lending.PatronRepository
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Repository

@Repository
class JdbcPatronRepository(private val jdbc: JdbcTemplate) : PatronRepository {
    override fun find(id: PatronId): Patron? = null

    override fun findByHold(holdId: HoldId): Patron? = null
}
