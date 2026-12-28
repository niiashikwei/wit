package shop.api;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;

/** A record can't be a JPA entity (it has no no-argument constructor and its fields are final). */
@Entity
public record UserRecord(@Id Long id, @Column(name = "email_address") String email) {
}
