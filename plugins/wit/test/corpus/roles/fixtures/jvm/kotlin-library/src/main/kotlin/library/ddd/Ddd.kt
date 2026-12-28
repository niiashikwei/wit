package library.ddd

abstract class Entity<ID>(open val id: ID)

abstract class AggregateRoot<ID>(id: ID) : Entity<ID>(id) {
    private val events = mutableListOf<DomainEvent>()
}

interface ValueObject

interface DomainEvent

interface Repository<T, ID> {
    fun find(id: ID): T?
}

interface DomainService

interface ApplicationService
