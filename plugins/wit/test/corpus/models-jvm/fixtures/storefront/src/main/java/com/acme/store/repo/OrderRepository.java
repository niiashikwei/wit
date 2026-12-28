package com.acme.store.repo;

import com.acme.store.domain.Order;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;

public interface OrderRepository extends JpaRepository<Order, Long> {

    @Query(value = "select * from orders o join customers c on c.id = o.customer_id where o.status = :status", nativeQuery = true)
    List<Order> byStatus(String status);

    @Query("select o from Order o where o.customer.email = ?1")
    List<Order> forCustomer(String email);
}
