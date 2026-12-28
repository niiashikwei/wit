package example.order;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional
public class OrderManagement {
    private final Orders orders;

    public OrderManagement(Orders orders) {
        this.orders = orders;
    }
}
