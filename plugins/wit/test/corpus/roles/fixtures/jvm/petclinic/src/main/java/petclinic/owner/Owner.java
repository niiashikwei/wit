package petclinic.owner;

import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import petclinic.model.Person;

@Entity
@Table(name = "owners")
public class Owner extends Person {
    private String address;
    private String city;
}
