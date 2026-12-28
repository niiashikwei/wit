package example.order;

import java.util.Optional;

import org.jmolecules.ddd.annotation.Repository;

@Repository
public interface Orders {
    Order save(Order order);

    Optional<Order> findById(Order.OrderId id);
}
