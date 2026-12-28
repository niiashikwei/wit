package example.customer;

import org.jmolecules.ddd.types.Repository;

import example.customer.Customer.CustomerId;

public interface Customers extends Repository<Customer, CustomerId> {
    Customer save(Customer customer);
}
