package library.lending

import library.ddd.DomainService

class HoldPolicy : DomainService {
    fun canHold(patron: Patron, book: Book): Boolean = true
}
