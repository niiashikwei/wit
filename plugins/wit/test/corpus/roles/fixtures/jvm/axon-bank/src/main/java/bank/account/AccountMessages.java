package bank.account;

public final class AccountMessages {
    private AccountMessages() {}
}

record OpenAccountCommand(String id) {}

record AccountOpenedEvent(String id) {}
