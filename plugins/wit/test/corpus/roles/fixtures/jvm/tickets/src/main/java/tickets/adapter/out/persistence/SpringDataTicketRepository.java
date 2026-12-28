package tickets.adapter.out.persistence;

import java.util.UUID;

import org.springframework.data.repository.CrudRepository;

interface SpringDataTicketRepository extends CrudRepository<TicketJpaEntity, UUID> {}
