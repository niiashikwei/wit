package giftcard.command

import org.axonframework.commandhandling.CommandHandler
import org.axonframework.eventsourcing.EventSourcingHandler
import org.axonframework.modelling.command.AggregateIdentifier
import org.axonframework.modelling.command.AggregateLifecycle.apply
import org.axonframework.spring.stereotype.Aggregate

@Aggregate
class GiftCard() {
    @AggregateIdentifier
    lateinit var id: String
    private var remaining: Int = 0

    @CommandHandler
    constructor(command: IssueCmd) : this() {
        apply(IssuedEvt(command.id, command.amount))
    }

    @EventSourcingHandler
    fun on(event: IssuedEvt) {
        id = event.id
        remaining = event.amount
    }
}
