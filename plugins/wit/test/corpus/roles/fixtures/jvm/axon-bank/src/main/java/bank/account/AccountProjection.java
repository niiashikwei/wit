package bank.account;

import org.axonframework.eventhandling.EventHandler;
import org.axonframework.queryhandling.QueryHandler;
import org.springframework.stereotype.Component;

@Component
public class AccountProjection {
    @EventHandler
    public void on(AccountOpenedEvent event) {}

    @QueryHandler
    public long balance(String id) {
        return 0;
    }
}
