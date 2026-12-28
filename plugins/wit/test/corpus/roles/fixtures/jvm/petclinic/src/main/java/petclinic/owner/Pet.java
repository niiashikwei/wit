package petclinic.owner;

import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import petclinic.model.NamedEntity;

@Entity
@Table(name = "pets")
public class Pet extends NamedEntity {
    private java.time.LocalDate birthDate;
}
