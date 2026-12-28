package bank.account;

import org.axonframework.commandhandling.CommandHandler;
import org.springframework.stereotype.Component;

@Component
class TransferHandler {
    @CommandHandler
    void handle(OpenAccountCommand command) {}
}
