package io.staffing.people;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.OneToMany;
import jakarta.persistence.PrimaryKeyJoinColumn;
import jakarta.persistence.Table;

import java.util.HashSet;
import java.util.Set;

@Entity
@Table(name = "managers")
@PrimaryKeyJoinColumn(name = "manager_id")
public class Manager extends Employee {

    @Column(name = "budget_cents")
    private long budgetCents;

    @OneToMany(mappedBy = "head")
    private Set<Department> departments = new HashSet<>();

    protected Manager() {
    }
}
