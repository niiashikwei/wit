package bank.account;

import org.axonframework.modelling.command.AggregateIdentifier;
import org.axonframework.modelling.command.AggregateRoot;

@AggregateRoot
public class Overdraft {
    @AggregateIdentifier
    private String accountId;
    private long limit;
}
