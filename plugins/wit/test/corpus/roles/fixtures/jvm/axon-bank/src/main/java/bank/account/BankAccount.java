package bank.account;

import static org.axonframework.modelling.command.AggregateLifecycle.apply;

import org.axonframework.commandhandling.CommandHandler;
import org.axonframework.eventsourcing.EventSourcingHandler;
import org.axonframework.modelling.command.AggregateIdentifier;
import org.axonframework.spring.stereotype.Aggregate;

@Aggregate
public class BankAccount {

    @AggregateIdentifier
    private String id;
    private long balance;

    protected BankAccount() {}

    @CommandHandler
    public BankAccount(OpenAccountCommand command) {
        apply(new AccountOpenedEvent(command.id()));
    }

    @EventSourcingHandler
    public void on(AccountOpenedEvent event) {
        this.id = event.id();
    }
}
