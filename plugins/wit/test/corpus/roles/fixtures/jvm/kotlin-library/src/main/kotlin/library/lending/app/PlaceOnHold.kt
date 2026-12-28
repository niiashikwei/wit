package library.lending.app

import library.ddd.ApplicationService
import library.lending.PatronRepository
import org.springframework.stereotype.Service

@Service
class PlaceOnHold(private val patrons: PatronRepository) : ApplicationService {
    fun execute(patronId: String, bookId: String) = Unit
}
