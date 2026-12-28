package bank.account;

import org.axonframework.modelling.saga.SagaEventHandler;
import org.axonframework.spring.stereotype.Saga;

@Saga
public class TransferSaga {
    @SagaEventHandler(associationProperty = "id")
    public void on(AccountOpenedEvent event) {}
}
