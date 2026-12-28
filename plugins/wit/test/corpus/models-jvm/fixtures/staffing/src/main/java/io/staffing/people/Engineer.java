package io.staffing.people;

import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;

import java.util.HashSet;
import java.util.Set;

@Entity
public class Engineer extends Employee {

    private String level;

    @ElementCollection
    private Set<String> skills = new HashSet<>();

    protected Engineer() {
    }
}
